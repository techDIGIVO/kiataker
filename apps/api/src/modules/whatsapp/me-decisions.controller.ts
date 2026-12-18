import { Body, Controller, Get, Headers, Param, Post } from "@nestjs/common";
import { ReportSomethingSchema, SettleDecisionSchema } from "@kiataker/contracts";
import { DecisionService } from "./decisions.service.js";
import { PrismaService } from "../../common/prisma/prisma.service.js";
import { IdempotencyService } from "../../common/idempotency/idempotency.service.js";
import { validate } from "../../common/validation/validate.js";
import { Forbidden } from "../../common/errors/domain-errors.js";
import { CurrentUser, type RequestUser } from "../../common/auth/current-user.decorator.js";

/**
 * The landlord app's decisions and reports, on the same engine as the chat (WEB-10): the decisions
 * are the chat's, settled by the same commands, and Report something opens the same case.
 */
@Controller("me")
export class MeDecisionsController {
  constructor(
    private readonly decisions: DecisionService,
    private readonly prisma: PrismaService,
    private readonly idempotency: IdempotencyService,
  ) {}

  @Get("decisions")
  list(@CurrentUser() user: RequestUser) {
    return this.decisions.forApp(user.sub);
  }

  @Post("decisions/:key")
  settle(@CurrentUser() user: RequestUser, @Param("key") key: string, @Body() body: unknown) {
    return this.decisions.settle(user.sub, key, validate(SettleDecisionSchema, body));
  }

  /** Report something (WA-11): opens a case for our team. Idempotent by key, so an offline capture syncs once. */
  @Post("reports")
  async report(@CurrentUser() user: RequestUser, @Body() body: unknown, @Headers("idempotency-key") idempotencyKey?: string) {
    const input = validate(ReportSomethingSchema, body);
    let where = "";
    if (input.propertyId) {
      const link = await this.prisma.propertyParticipant.findFirst({ where: { participantId: user.sub, propertyId: input.propertyId }, include: { property: true } });
      if (!link) throw new Forbidden("This property is not on your account");
      where = ` at ${link.property.unit ? `${link.property.unit}, ` : ""}${link.property.addressRaw}`;
    }
    const { result } = await this.idempotency.run(idempotencyKey, user.sub, this.idempotency.hashRequest(input), async () => {
      await this.decisions.openCase(user.sub, `${input.urgent ? "URGENT: " : ""}Reported in the app: ${input.category}${where}: ${input.description}`);
      return { received: true };
    });
    return result;
  }
}
