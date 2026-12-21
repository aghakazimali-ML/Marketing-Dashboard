-- CreateTable
CREATE TABLE "ChannelDailyBreakdown" (
    "id" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "dimension" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'import',

    CONSTRAINT "ChannelDailyBreakdown_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChannelDailyBreakdown_channelId_dimension_date_idx" ON "ChannelDailyBreakdown"("channelId", "dimension", "date");

-- CreateIndex
CREATE UNIQUE INDEX "ChannelDailyBreakdown_channelId_dimension_date_key_key" ON "ChannelDailyBreakdown"("channelId", "dimension", "date", "key");

-- AddForeignKey
ALTER TABLE "ChannelDailyBreakdown" ADD CONSTRAINT "ChannelDailyBreakdown_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
