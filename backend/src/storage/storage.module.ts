import { Global, Module } from "@nestjs/common";
import { PendingAudioStore } from "./pending-audio.store";

@Global()
@Module({ providers: [PendingAudioStore], exports: [PendingAudioStore] })
export class StorageModule {}
