import { Injectable } from "@nestjs/common";
import {
  SignupSchema,
  SendCodeSchema,
  VerifyCodeSchema,
  LoginSchema,
  SetPasswordSchema,
  ForgotPasswordSchema,
  ResetPasswordSchema,
  AcceptTermsSchema,
  type TokenPair,
  type Me,
} from "@kiataker/contracts";
import { PrismaService } from "../../common/prisma/prisma.service.js";
import { CryptoService } from "../../common/crypto/crypto.service.js";
import { TokenService } from "../../common/auth/token.service.js";
import { OutboxService } from "../../common/outbox/outbox.service.js";
import { AuditService } from "../../common/audit/audit.service.js";
import { validate } from "../../common/validation/validate.js";
import {
  Conflict,
  NotFound,
  Unauthenticated,
  DomainError,
} from "../../common/errors/domain-errors.js";
import { ErrorCode } from "@kiataker/contracts";
import { env } from "../../common/config/env.js";
import { HttpStatus } from "@nestjs/common";
import { OutboundService } from "../../common/messaging/outbound.service.js";

/** Wrong guesses allowed per one-time code before it is burned. */
const MAX_CODE_ATTEMPTS = 5;
/** One-time codes that can be issued to one contact within an hour. */
const MAX_CODES_PER_HOUR = 5;

/** Login lockout policy (SI-APP-05). */
const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_LOCK_MINUTES = 15;
/** Password reset token lifetime (SI-APP-04). */
const RESET_TOKEN_TTL_MIN = 30;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly tokens: TokenService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly outbound: OutboundService,
  ) {}

  /**
   * Echo the one-time code in the response only for the local simulator. Doing so on a public
   * deployment would let anyone sign in as any phone number or email.
   */
  private exposeDevCode(channel: string) {
    const fake = channel === "EMAIL" ? env.EMAIL_ADAPTER === "fake" : env.WHATSAPP_ADAPTER === "fake";
    return fake && env.DEV_TOOLS;
  }

  /**
   * Deliver a one-time code. Email goes through the email adapter (Resend in production).
   * WhatsApp codes need a Meta AUTHENTICATION template, which is not set up yet, so they are
   * delivered only by the local simulator for now.
   */
  private async deliverCode(channel: string, target: string, code: string): Promise<void> {
    if (channel !== "EMAIL") return;
    const delivery = await this.outbound.email(
      target,
      `Your Kiataker code is ${code}`,
      `Your Kiataker sign-in code is ${code}.\n\nIt expires in 10 minutes. If you didn't ask for it, you can ignore this email.`,
    );
    if (delivery.status === "failed") {
      throw new DomainError(
        ErrorCode.CONTACT_VERIFICATION_REQUIRED,
        "We couldn't send the code just now. Please request a new one in a minute.",
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  /** ACC: say hello, create an account, verify contact details (GJ-01). */
  async signup(body: unknown): Promise<{ participantId: string; devCode?: string }> {
    const input = validate(SignupSchema, body);
    const target = input.channel === "EMAIL" ? input.email : input.phone;
    if (!target) throw new Conflict("A phone or email is required for the chosen channel");
    const valueHash = this.crypto.valueHash(target);

    const existing = await this.prisma.contactPoint.findUnique({
      where: { channel_valueHash: { channel: input.channel, valueHash } },
    });
    if (existing) throw new Conflict("This contact is already registered");

    const code = this.crypto.randomCode();
    const participantId = await this.prisma.$transaction(async (tx) => {
      const participant = await tx.participant.create({
        data: { displayName: input.displayName, kind: "LANDLORD", status: "ACTIVE" },
      });
      await tx.contactPoint.create({
        data: {
          participantId: participant.id,
          channel: input.channel,
          valueHash,
          valueEncrypted: this.crypto.encrypt(target),
          primary: true,
        },
      });
      await tx.contactVerificationCode.create({
        data: {
          targetHash: valueHash,
          codeHash: this.crypto.valueHash(code),
          channel: input.channel,
          expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        },
      });
      await this.outbox.emit(tx, "participant.signed_up", participant.id, { channel: input.channel });
      await this.audit.record(tx, {
        actor: participant.id,
        action: "participant.signup",
        objectRef: `participant:${participant.id}`,
      });
      return participant.id;
    });

    await this.deliverCode(input.channel, target, code);
    // Fake adapter: the local WhatsApp/email simulator delivers the code (§44.1).
    return { participantId, ...(this.exposeDevCode(input.channel) ? { devCode: code } : {}) };
  }

  async sendCode(body: unknown): Promise<{ sent: true; devCode?: string }> {
    const input = validate(SendCodeSchema, body);
    const valueHash = this.crypto.valueHash(input.target);
    // Cap codes per contact per hour: with MAX_CODE_ATTEMPTS guesses each, this bounds how many
    // guesses anyone gets at one contact's code, regardless of how many IPs they use.
    const recent = await this.prisma.contactVerificationCode.count({
      where: { targetHash: valueHash, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
    });
    if (recent >= MAX_CODES_PER_HOUR) {
      throw new DomainError(
        ErrorCode.CONTACT_VERIFICATION_REQUIRED,
        "Too many codes requested. Please wait an hour and try again.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const code = this.crypto.randomCode();
    await this.prisma.$transaction([
      // Only the newest code is valid.
      this.prisma.contactVerificationCode.updateMany({
        where: { targetHash: valueHash, consumedAt: null, supersededAt: null },
        data: { supersededAt: new Date() },
      }),
      this.prisma.contactVerificationCode.create({
        data: {
          targetHash: valueHash,
          codeHash: this.crypto.valueHash(code),
          channel: input.channel,
          expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        },
      }),
    ]);
    await this.deliverCode(input.channel, input.target, code);
    return { sent: true, ...(this.exposeDevCode(input.channel) ? { devCode: code } : {}) };
  }

  async verifyCode(body: unknown): Promise<TokenPair> {
    const input = validate(VerifyCodeSchema, body);
    const valueHash = this.crypto.valueHash(input.target);
    const code = await this.prisma.contactVerificationCode.findFirst({
      where: { targetHash: valueHash, consumedAt: null, supersededAt: null },
      orderBy: { createdAt: "desc" },
    });
    if (!code || code.expiresAt < new Date()) {
      throw new DomainError(
        ErrorCode.CONTACT_VERIFICATION_REQUIRED,
        "No valid code. Request a new one.",
        HttpStatus.BAD_REQUEST,
      );
    }
    if (code.attempts >= MAX_CODE_ATTEMPTS) {
      throw new DomainError(
        ErrorCode.CONTACT_VERIFICATION_REQUIRED,
        "Too many wrong attempts. Request a new code.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (code.codeHash !== this.crypto.valueHash(input.code)) {
      const attempts = code.attempts + 1;
      await this.prisma.contactVerificationCode.update({
        where: { id: code.id },
        // Burn the code on the last allowed wrong guess.
        data: { attempts, ...(attempts >= MAX_CODE_ATTEMPTS ? { supersededAt: new Date() } : {}) },
      });
      throw new DomainError(
        ErrorCode.CONTACT_VERIFICATION_REQUIRED,
        attempts >= MAX_CODE_ATTEMPTS ? "Too many wrong attempts. Request a new code." : "That code is not correct",
        attempts >= MAX_CODE_ATTEMPTS ? HttpStatus.TOO_MANY_REQUESTS : HttpStatus.BAD_REQUEST,
      );
    }

    const contact = await this.prisma.contactPoint.findUnique({
      where: { channel_valueHash: { channel: input.channel, valueHash } },
      include: { participant: true },
    });
    if (!contact) throw new NotFound("No account for this contact");

    const participant = await this.prisma.$transaction(async (tx) => {
      await tx.contactVerificationCode.update({
        where: { id: code.id },
        data: { consumedAt: new Date() },
      });
      await tx.contactPoint.update({ where: { id: contact.id }, data: { verifiedAt: new Date() } });
      const p = await tx.participant.update({
        where: { id: contact.participantId },
        data: input.channel === "EMAIL" ? { emailVerified: true } : { phoneVerified: true },
      });
      await this.outbox.emit(tx, "contact.verified", p.id, { channel: input.channel });
      return p;
    });

    return this.issueTokens(participant.id, participant.kind, input.device);
  }

  async login(body: unknown): Promise<TokenPair> {
    const input = validate(LoginSchema, body);
    const valueHash = this.crypto.valueHash(input.email);
    const contact = await this.prisma.contactPoint.findUnique({
      where: { channel_valueHash: { channel: "EMAIL", valueHash } },
      include: { participant: true },
    });
    const participant = contact?.participant;

    // Locked out? Refuse before even checking the password (SI-APP-05).
    if (participant?.lockedUntil && participant.lockedUntil > new Date()) {
      throw new Unauthenticated(
        `Too many attempts. For your safety, sign-in is paused for ${LOGIN_LOCK_MINUTES} minutes. You can sign in with a code instead.`,
      );
    }

    const stored = participant?.passwordHash;
    const okPassword = !!stored && (await this.crypto.verifyPassword(input.password, stored));
    if (!participant || !stored || !okPassword) {
      if (participant) await this.registerFailedLogin(participant.id, participant.failedLoginAttempts);
      throw new Unauthenticated("Email or password is wrong");
    }
    if (participant.status !== "ACTIVE") throw new Unauthenticated("This account is not active");

    // Success: clear any failed-attempt state, and upgrade a legacy scrypt hash to Argon2id.
    if (participant.failedLoginAttempts > 0 || participant.lockedUntil) {
      await this.prisma.participant.update({
        where: { id: participant.id },
        data: { failedLoginAttempts: 0, lockedUntil: null },
      });
    }
    if (this.crypto.needsRehash(stored)) {
      const upgraded = await this.crypto.hashPassword(input.password);
      await this.prisma.participant.update({
        where: { id: participant.id },
        data: { passwordHash: upgraded },
      });
    }
    return this.issueTokens(participant.id, participant.kind, input.device);
  }

  /** Count a failed sign-in and lock the account once the threshold is hit (SI-APP-05). */
  private async registerFailedLogin(participantId: string, current: number): Promise<void> {
    const attempts = current + 1;
    const lock = attempts >= LOGIN_MAX_ATTEMPTS;
    await this.prisma.participant.update({
      where: { id: participantId },
      data: {
        failedLoginAttempts: attempts,
        ...(lock ? { lockedUntil: new Date(Date.now() + LOGIN_LOCK_MINUTES * 60 * 1000) } : {}),
      },
    });
    if (lock) {
      // Out-of-band lockout notice — delivered by the notification queue (WhatsApp/email).
      await this.prisma.$transaction((tx) =>
        this.outbox.emit(tx, "account.locked", participantId, { minutes: LOGIN_LOCK_MINUTES }),
      );
    }
  }

  /**
   * Begin password recovery (SI-APP-04). Always returns the same shape whether or not
   * the email matches an account (no user enumeration). In fake mode the token is
   * returned so the local flow works without a live email provider; in production the
   * `password.reset_requested` event is delivered by the notification queue (Postmark).
   */
  async forgotPassword(body: unknown): Promise<{ sent: true; devResetToken?: string }> {
    const input = validate(ForgotPasswordSchema, body);
    const valueHash = this.crypto.valueHash(input.email);
    const contact = await this.prisma.contactPoint.findUnique({
      where: { channel_valueHash: { channel: "EMAIL", valueHash } },
    });
    let devResetToken: string | undefined;
    // At most 3 reset emails an hour per account, so the form can't be used to flood an inbox.
    const recent = contact
      ? await this.prisma.passwordResetToken.count({ where: { participantId: contact.participantId, createdAt: { gt: new Date(Date.now() - 60 * 60 * 1000) } } })
      : 0;
    if (contact && recent < 3) {
      const token = this.crypto.resetCode();
      await this.prisma.$transaction(async (tx) => {
        await tx.passwordResetToken.create({
          data: {
            participantId: contact.participantId,
            // Stored as typed without its dash; the reset strips spaces and dashes the same way.
            tokenHash: this.crypto.valueHash(token.replace(/-/g, "")),
            expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MIN * 60 * 1000),
          },
        });
        await this.outbox.emit(tx, "password.reset_requested", contact.participantId, { via: "EMAIL" });
      });
      const delivery = await this.outbound.email(
        input.email,
        "Reset your Kiataker password",
        `Your Kiataker password reset code is ${token}. Enter it in the Kiataker app within ${RESET_TOKEN_TTL_MIN} minutes. If you didn't ask for it, you can ignore this email: your password hasn't changed.`,
      );
      if (delivery.status !== "sent" && this.exposeDevCode("EMAIL")) devResetToken = token;
    }
    return { sent: true, ...(devResetToken ? { devResetToken } : {}) };
  }

  /** Complete password recovery: consume the token, set the new password, sign out everywhere. */
  async resetPassword(body: unknown): Promise<{ ok: true }> {
    const input = validate(ResetPasswordSchema, body);
    const tokenHash = this.crypto.valueHash(input.token.replace(/[\s-]/g, ""));
    const row = await this.prisma.passwordResetToken.findFirst({
      where: { tokenHash, consumedAt: null },
      orderBy: { createdAt: "desc" },
    });
    if (!row || row.expiresAt < new Date()) {
      throw new DomainError(
        ErrorCode.CONTACT_VERIFICATION_REQUIRED,
        "That code didn't work or has expired. Request a new one.",
        HttpStatus.BAD_REQUEST,
      );
    }
    const passwordHash = await this.crypto.hashPassword(input.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.update({ where: { id: row.id }, data: { consumedAt: new Date() } });
      await tx.participant.update({
        where: { id: row.participantId },
        data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
      });
      // A reset signs the account out of every device (defence in depth).
      await tx.session.updateMany({
        where: { participantId: row.participantId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.record(tx, {
        actor: row.participantId,
        action: "account.password_reset",
        objectRef: `participant:${row.participantId}`,
      });
    });
    return { ok: true };
  }

  /** Set or change the account password (SI-APP-02). Requires the current one if set. */
  async setPassword(participantId: string, body: unknown): Promise<{ ok: true }> {
    const input = validate(SetPasswordSchema, body);
    const p = await this.prisma.participant.findUnique({ where: { id: participantId } });
    if (!p) throw new NotFound("Account not found");
    if (p.passwordHash) {
      if (!input.currentPassword || !(await this.crypto.verifyPassword(input.currentPassword, p.passwordHash))) {
        throw new Unauthenticated("Your current password is wrong");
      }
    }
    const passwordHash = await this.crypto.hashPassword(input.newPassword);
    await this.prisma.$transaction(async (tx) => {
      await tx.participant.update({ where: { id: participantId }, data: { passwordHash } });
      await this.audit.record(tx, {
        actor: participantId,
        action: "account.password_set",
        objectRef: `participant:${participantId}`,
      });
    });
    return { ok: true };
  }

  /**
   * Exchange a refresh token for a fresh pair. The presented token must match a
   * live, non-revoked session (SI-APP-08), and it is rotated: the old token is
   * retired and a new one bound to the same session, so a leaked or already-used
   * refresh token cannot be replayed (SI-APP-06).
   */
  async refresh(refreshToken: string): Promise<TokenPair> {
    let sub: string;
    try {
      sub = this.tokens.verifyRefresh(refreshToken).sub;
    } catch {
      throw new Unauthenticated("Session expired");
    }
    const presentedHash = this.crypto.valueHash(refreshToken);
    const session = await this.prisma.session.findFirst({
      where: { participantId: sub, refreshTokenHash: presentedHash, revokedAt: null },
    });
    if (!session || session.expiresAt < new Date()) throw new Unauthenticated("Session expired");

    const participant = await this.prisma.participant.findUnique({ where: { id: sub } });
    if (!participant || participant.status !== "ACTIVE") throw new Unauthenticated();

    const nextRefresh = this.tokens.signRefresh(participant.id);
    await this.prisma.session.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: this.crypto.valueHash(nextRefresh),
        expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL * 1000),
      },
    });
    return {
      accessToken: this.tokens.signAccess({ sub: participant.id, kind: participant.kind, sid: session.id }),
      refreshToken: nextRefresh,
      expiresIn: env.ACCESS_TOKEN_TTL,
    };
  }

  /** Sign out: revoke the session behind this refresh token. Idempotent (SI-APP-08). */
  async logout(refreshToken: string): Promise<{ ok: true }> {
    try {
      const { sub } = this.tokens.verifyRefresh(refreshToken);
      await this.prisma.session.updateMany({
        where: { participantId: sub, refreshTokenHash: this.crypto.valueHash(refreshToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    } catch {
      /* an already-invalid token needs no action — sign-out is best-effort and idempotent */
    }
    return { ok: true };
  }

  async me(participantId: string): Promise<Me> {
    const p = await this.prisma.participant.findUnique({
      where: { id: participantId },
      include: {
        seatAssignments: { include: { seat: { include: { commandCentre: true } } } },
        contactPoints: true,
      },
    });
    if (!p) throw new NotFound("Account not found");
    const contact = (channel: "EMAIL" | "WHATSAPP" | "PHONE") => {
      const c = p.contactPoints.filter((x) => x.channel === channel).sort((a, b) => Number(b.primary) - Number(a.primary))[0];
      try {
        return c ? this.crypto.decrypt(c.valueEncrypted) : null;
      } catch {
        return null;
      }
    };
    const email = contact("EMAIL");
    const phone = contact("WHATSAPP") ?? contact("PHONE");
    return {
      id: p.id,
      displayName: p.displayName,
      kind: p.kind,
      emailVerified: p.emailVerified,
      phoneVerified: p.phoneVerified,
      maskedEmail: email ? email.replace(/^(.)[^@]*(@.*)$/, "$1•••$2") : null,
      maskedPhone: phone ? `${phone.slice(0, 4)} •••• ${phone.slice(-4)}` : null,
      memberSince: p.createdAt.toISOString(),
      seats: p.seatAssignments.map((a) => ({
        centre: a.seat.commandCentre.key,
        role: a.seat.role,
      })),
    };
  }

  /** Combined acceptance of Terms, Mandate and privacy notice in one step (ACC-02). */
  async acceptTerms(participantId: string, body: unknown): Promise<{ accepted: true }> {
    const input = validate(AcceptTermsSchema, body);
    // Idempotent at the version level (ACC-02): a second tap, or re-accepting a version already
    // on record, records nothing new. "One tap = one acceptance", double-tap safe.
    const already = await this.prisma.termsAcceptanceVersion.findMany({
      where: { acceptance: { participantId }, termsVersionId: { in: input.termsVersionIds } },
      select: { termsVersionId: true },
    });
    const seen = new Set(already.map((a) => a.termsVersionId));
    const toRecord = input.termsVersionIds.filter((id) => !seen.has(id));
    if (toRecord.length === 0) return { accepted: true };

    await this.prisma.$transaction(async (tx) => {
      const acceptance = await tx.termsAcceptance.create({
        data: { participantId, channel: input.channel },
      });
      for (const termsVersionId of toRecord) {
        await tx.termsAcceptanceVersion.create({
          data: { acceptanceId: acceptance.id, termsVersionId },
        });
      }
      await this.outbox.emit(tx, "terms.accepted", participantId, { count: toRecord.length });
      await this.audit.record(tx, {
        actor: participantId,
        action: "terms.accept",
        objectRef: `participant:${participantId}`,
        after: { termsVersionIds: toRecord },
      });
    });
    return { accepted: true };
  }

  private async issueTokens(
    participantId: string,
    kind: Me["kind"],
    deviceId?: string,
  ): Promise<TokenPair> {
    // Create the session first so the access token can carry its id (sid); the guard
    // validates that session on every request (SI-APP-08).
    const refreshToken = this.tokens.signRefresh(participantId);
    const session = await this.prisma.session.create({
      data: {
        participantId,
        deviceId: deviceId ?? null,
        refreshTokenHash: this.crypto.valueHash(refreshToken),
        expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL * 1000),
      },
    });
    const accessToken = this.tokens.signAccess({ sub: participantId, kind, sid: session.id });
    return { accessToken, refreshToken, expiresIn: env.ACCESS_TOKEN_TTL };
  }
}
