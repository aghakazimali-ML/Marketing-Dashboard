-- CreateTable
CREATE TABLE "ChannelAudience" (
    "id" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "dimension" TEXT NOT NULL,
    "asOf" TIMESTAMP(3) NOT NULL,
    "key" TEXT NOT NULL,
    "followers" INTEGER NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChannelAudience_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChannelAudience_channelId_dimension_asOf_idx" ON "ChannelAudience"("channelId", "dimension", "asOf");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelAudience_channelId_dimension_asOf_key_key" ON "ChannelAudience"("channelId", "dimension", "asOf", "key");

-- AddForeignKey
ALTER TABLE "ChannelAudience" ADD CONSTRAINT "ChannelAudience_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
