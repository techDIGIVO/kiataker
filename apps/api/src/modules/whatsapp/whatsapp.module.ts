import { Module } from "@nestjs/common";
import { WhatsAppController } from "./whatsapp.controller.js";
import { AiAdminController } from "./ai-admin.controller.js";
import { ChannelAdminController } from "./channel.controller.js";
import { WebChatController } from "./web-chat.controller.js";
import { AppChatController } from "./app-chat.controller.js";
import { AgentService } from "./agent.service.js";
import { DecisionService } from "./decisions.service.js";
import { ConversationService } from "./conversation.service.js";
import { MetaService } from "./meta.service.js";
import { ChannelService } from "./channel.service.js";
import { AiService } from "./ai.service.js";
import { IntegrationsService } from "./integrations.service.js";
import { PropertyModule } from "../property/property.module.js";
import { TenancyModule } from "../tenancy/tenancy.module.js";
import { ActionModule } from "../action/action.module.js";
import { NoticesModule } from "../notices/notices.module.js";
import { MaintenanceModule } from "../maintenance/maintenance.module.js";
import { PaymentsModule } from "../payments/payments.module.js";
import { DocumentsModule } from "../documents/documents.module.js";
import { ConditionModule } from "../condition/condition.module.js";
import { ScopeModule } from "../scope/scope.module.js";
import { NdpaModule } from "../ndpa/ndpa.module.js";
import { InformationModule } from "../information/information.module.js";
import { RentModule } from "../rent/rent.module.js";
import { PushModule } from "../push/push.module.js";
import { MeDecisionsController } from "./me-decisions.controller.js";

@Module({
  imports: [PropertyModule, TenancyModule, ActionModule, NoticesModule, MaintenanceModule, PaymentsModule, DocumentsModule, ConditionModule, ScopeModule, NdpaModule, InformationModule, RentModule, PushModule],
  controllers: [WhatsAppController, AiAdminController, ChannelAdminController, WebChatController, AppChatController, MeDecisionsController],
  providers: [ConversationService, AgentService, DecisionService, MetaService, ChannelService, AiService, IntegrationsService],
})
export class WhatsAppModule {}
