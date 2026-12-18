import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { TokenService, type AccessClaims } from "./token.service.js";
import { IS_PUBLIC_KEY } from "./public.decorator.js";
import { Unauthenticated } from "../errors/domain-errors.js";
import { PrismaService } from "../prisma/prisma.service.js";

/** Global auth guard. Verifies the bearer access token unless the route is @Public. */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly tokens: TokenService,
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) throw new Unauthenticated();

    let claims: AccessClaims;
    try {
      claims = this.tokens.verifyAccess(header.slice(7));
    } catch {
      throw new Unauthenticated("Session expired or invalid");
    }

    // SI-APP-08: the session behind this token must still be live. Checked on every
    // request so a revoked session (remote sign-out) stops working within seconds,
    // not whenever the short-lived access token would have expired on its own.
    if (!claims.sid) throw new Unauthenticated("Session expired or invalid");
    const session = await this.prisma.session.findUnique({ where: { id: claims.sid } });
    if (!session || session.revokedAt !== null || session.expiresAt < new Date()) {
      throw new Unauthenticated("Session ended. Sign in again.");
    }

    (req as Request & { user: unknown }).user = claims;
    return true;
  }
}
