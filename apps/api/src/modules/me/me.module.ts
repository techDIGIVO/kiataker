import { Module } from "@nestjs/common";
import { MeController } from "./me.controller.js";
import { MeService } from "./me.service.js";
import { NdpaModule } from "../ndpa/ndpa.module.js";

@Module({
  imports: [NdpaModule],
  controllers: [MeController],
  providers: [MeService],
})
export class MeModule {}
