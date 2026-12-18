import { Controller, Delete, Get, Param } from "@nestjs/common";
import { MeService } from "./me.service.js";
import { CurrentUser, type RequestUser } from "../../common/auth/current-user.decorator.js";

/** Landlord self-service reads for the mobile app (scoped to the signed-in landlord). */
@Controller("me")
export class MeController {
  constructor(private readonly me: MeService) {}

  @Get("properties")
  properties(@CurrentUser() user: RequestUser) {
    return this.me.properties(user.sub);
  }

  @Get("properties/:id")
  property(@CurrentUser() user: RequestUser, @Param("id") id: string) {
    return this.me.propertyDetail(user.sub, id);
  }

  @Get("tenancies")
  tenancies(@CurrentUser() user: RequestUser) {
    return this.me.tenancies(user.sub);
  }

  @Get("documents")
  documents(@CurrentUser() user: RequestUser) {
    return this.me.documents(user.sub);
  }

  @Get("notices")
  notices(@CurrentUser() user: RequestUser) {
    return this.me.notices(user.sub);
  }

  /** The Terms of Use and Realty Mandates accepted, with their Acceptance Records (read-only). */
  @Get("agreements")
  agreements(@CurrentUser() user: RequestUser) {
    return this.me.agreements(user.sub);
  }

  @Get("sessions")
  sessions(@CurrentUser() user: RequestUser) {
    return this.me.sessions(user.sub, user.sid);
  }

  @Delete("sessions/:id")
  revokeSession(@CurrentUser() user: RequestUser, @Param("id") id: string) {
    return this.me.revokeSession(user.sub, id);
  }

  /** Delete the signed-in landlord's account (App Store 5.1.1(v) / NDPA erasure). */
  @Delete("account")
  deleteAccount(@CurrentUser() user: RequestUser) {
    return this.me.deleteAccount(user.sub);
  }
}
