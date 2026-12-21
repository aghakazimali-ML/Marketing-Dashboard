-- CreateTable
CREATE TABLE "WebsitePeriodStat" (
    "id" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "key" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebsitePeriodStat_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WebsitePeriodStat_channelId_kind_periodStart_periodEnd_idx" ON "WebsitePeriodStat"("channelId", "kind", "periodStart", "periodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "WebsitePeriodStat_channelId_kind_periodStart_periodEnd_key_key" ON "WebsitePeriodStat"("channelId", "kind", "periodStart", "periodEnd", "key");

-- AddForeignKey
ALTER TABLE "WebsitePeriodStat" ADD CONSTRAINT "WebsitePeriodStat_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
