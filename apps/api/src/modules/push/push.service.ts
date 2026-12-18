import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../common/prisma/prisma.service.js";
import { ControlsService } from "../../common/controls/controls.service.js";
import { sendExpoPush } from "./expo-push.util.js";

/**
 * Push notifications to the landlord mobile app. Device tokens are registered on
 * sign-in; a proactive notification fans out to all of a participant's devices.
 * The whole channel fails closed behind the `channel.push` control (BP-08), and a
 * push failure never breaks the caller (WhatsApp delivery is unaffected).
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly controls: ControlsService,
  ) {}

  /** Register (or re-point) a device token to this participant. Idempotent by token. */
  async registerDevice(participantId: string, token: string, platform: string) {
    const existing = await this.prisma.pushDevice.findFirst({ where: { token } });
    if (existing) {
      return this.prisma.pushDevice.update({
        where: { id: existing.id },
        data: { participantId, platform },
      });
    }
    return this.prisma.pushDevice.create({ data: { participantId, token, platform } });
  }

  async unregisterDevice(participantId: string, token: string) {
    await this.prisma.pushDevice.deleteMany({ where: { participantId, token } });
    return { ok: true };
  }

  async devicesFor(participantId: string) {
    return this.prisma.pushDevice.findMany({ where: { participantId }, orderBy: { updatedAt: "desc" } });
  }

  /**
   * Fan a notification out to a participant's registered devices. No-op when the
   * push control is off or the participant has no devices.
   */
  async notifyParticipant(
    participantId: string,
    title: string,
    body: string,
    data?: Record<string, unknown>,
  ): Promise<{ sent: number }> {
    if (!(await this.controls.isEnabled("channel.push"))) return { sent: 0 };
    const devices = await this.prisma.pushDevice.findMany({ where: { participantId } });
    if (devices.length === 0) return { sent: 0 };
    const result = await sendExpoPush(devices.map((d) => ({ to: d.token, title, body, data })));
    if (result.sent > 0) this.logger.log(`push to ${participantId}: ${result.sent} delivered`);
    return { sent: result.sent };
  }
}
