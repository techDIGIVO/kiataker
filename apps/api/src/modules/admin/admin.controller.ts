import { Body, Controller, Get, NotFoundException, Param, Post, Put, UseGuards } from "@nestjs/common";
import { AdminService } from "./admin.service.js";
import { StaffGuard } from "./staff.guard.js";
import { ControlGovernanceService } from "../../common/controls/control-governance.service.js";
import { CurrentUser, type RequestUser } from "../../common/auth/current-user.decorator.js";

/** Admin surface (admin.kiataker.ng). Staff only, under least privilege. */
@UseGuards(StaffGuard)
@Controller("internal")
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly governance: ControlGovernanceService,
  ) {}

  /** Change a control. Low and medium apply at once; a high-risk change is held for CEO sign-off (GJ-18). */
  @Put("controls/:key")
  setControl(@CurrentUser() user: RequestUser, @Param("key") key: string, @Body() body: { enabled: boolean; reason?: string }) {
    return this.governance.requestChange(key, Boolean(body.enabled), user.sub, body.reason);
  }

  // Control-change sign-off (GJ-18). A high-risk change waits here until the CEO decides.
  @Get("control-changes")
  controlChanges() {
    return this.governance.board();
  }

  @Get("control-changes/pending")
  controlChangesPending() {
    return this.governance.pending();
  }

  @Post("control-changes/:id/approve")
  approveControlChange(@CurrentUser() user: RequestUser, @Param("id") id: string, @Body() body: { reason?: string }) {
    return this.governance.approve(id, user.sub, body.reason);
  }

  @Post("control-changes/:id/reject")
  rejectControlChange(@CurrentUser() user: RequestUser, @Param("id") id: string, @Body() body: { reason: string }) {
    return this.governance.reject(id, user.sub, body.reason);
  }

  @Post("control-changes/:id/cancel")
  cancelControlChange(@CurrentUser() user: RequestUser, @Param("id") id: string) {
    return this.governance.cancel(id, user.sub);
  }

  @Get("overview")
  overview() {
    return this.admin.overview();
  }

  @Get("landlords")
  landlords() {
    return this.admin.landlords();
  }

  /** Every property, newest first, with its kind, landlord, occupancy and current tenant. */
  @Get("board/properties")
  properties() {
    return this.admin.propertiesBoard();
  }

  /** Landlord 360: what they told the agent, their contacts, properties, tenancies and chats. */
  @Get("landlords/:id")
  landlord(@Param("id") id: string) {
    return this.admin.landlord(id);
  }

  /** Where the team met this landlord: LG or LCDA, channel and place. */
  @Put("landlords/:id/acquisition")
  setLandlordAcquisition(@CurrentUser() user: RequestUser, @Param("id") id: string, @Body() body: { lga?: string; source?: string; place?: string }) {
    return this.admin.setLandlordAcquisition(user.sub, id, body ?? {});
  }

  /** Field links: one per LG or LCDA and meeting, each with its own chat link and QR code. */
  /** Today's event: while it is on, Kiana welcomes people to it and asks about their CDA. */
  @Put("acquisition/event")
  setEvent(@CurrentUser() user: RequestUser, @Body() body: { active?: boolean; title?: string; lga?: string; cda?: string }) {
    return this.admin.setEvent(user.sub, body ?? {});
  }

  /** Get a tenant: the communities covered, and the addresses waiting to be placed (KO-GT-02). */
  @Get("letting/coverage")
  lettingCoverage() {
    return this.admin.lettingCoverage();
  }

  @Put("letting/coverage")
  setLettingCoverage(@CurrentUser() user: RequestUser, @Body() body: { communities?: string[] }) {
    return this.admin.setLettingCoverage(user.sub, body ?? {});
  }

  @Put("addresses/:reference/community")
  placeAddress(@CurrentUser() user: RequestUser, @Param("reference") reference: string, @Body() body: { community?: string }) {
    return this.admin.placeAddress(user.sub, reference, body ?? {});
  }

  @Get("acquisition/links")
  acquisitionLinks() {
    return this.admin.acquisitionLinks();
  }

  @Post("acquisition/links")
  createAcquisitionLink(@CurrentUser() user: RequestUser, @Body() body: { lga?: string; source?: string; place?: string; note?: string }) {
    return this.admin.createAcquisitionLink(user.sub, body ?? {});
  }

  @Put("acquisition/links/:id")
  setAcquisitionLinkActive(@Param("id") id: string, @Body() body: { active?: boolean }) {
    return this.admin.setAcquisitionLinkActive(id, body?.active !== false);
  }

  @Get("centres/operations/queue")
  operationsQueue() {
    return this.admin.operationsQueue();
  }

  @Get("controls")
  controls() {
    return this.admin.controls();
  }

  // Command Centre boards (operational surfaces for each engine).
  @Get("board/issues")
  issuesBoard() {
    return this.admin.issuesBoard();
  }

  @Get("board/issues/:id")
  async issueDetail(@Param("id") id: string) {
    const detail = await this.admin.issueDetail(id);
    if (!detail) throw new NotFoundException("Issue not found");
    return detail;
  }

  @Get("board/notices")
  noticesBoard() {
    return this.admin.noticesBoard();
  }

  @Get("board/arrears")
  arrearsBoard() {
    return this.admin.arrearsBoard();
  }

  @Get("board/reconciliations")
  reconciliationQueue() {
    return this.admin.reconciliationQueue();
  }
}
