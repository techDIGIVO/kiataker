import { Body, Controller, Delete, Get, Param, Post } from "@nestjs/common";
import { PushRegisterSchema } from "@kiataker/contracts";
import { PushService } from "./push.service.js";
import { validate } from "../../common/validation/validate.js";
import { CurrentUser, type RequestUser } from "../../common/auth/current-user.decorator.js";

/** Push device registration for the mobile app (scoped to the signed-in user). */
@Controller("me")
export class PushController {
  constructor(private readonly push: PushService) {}

  @Post("push-devices")
  register(@CurrentUser() user: RequestUser, @Body() body: unknown) {
    const input = validate(PushRegisterSchema, body);
    return this.push.registerDevice(user.sub, input.token, input.platform);
  }

  @Delete("push-devices/:token")
  unregister(@CurrentUser() user: RequestUser, @Param("token") token: string) {
    return this.push.unregisterDevice(user.sub, decodeURIComponent(token));
  }

  @Get("push-devices")
  list(@CurrentUser() user: RequestUser) {
    return this.push.devicesFor(user.sub);
  }
}
