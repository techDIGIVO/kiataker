import { Module } from "@nestjs/common";
import { ActionController, ActionAdminController } from "./action.controller.js";
import { ActionService } from "./action.service.js";
import { ActionProjector } from "./action-projector.service.js";
import { PushModule } from "../push/push.module.js";

@Module({
  imports: [PushModule],
  controllers: [ActionController, ActionAdminController],
  providers: [ActionService, ActionProjector],
  exports: [ActionService],
})
export class ActionModule {}
