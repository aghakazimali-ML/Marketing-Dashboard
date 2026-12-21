-- CreateTable
CREATE TABLE "SearchConsoleDaily" (
    "id" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "clicks" INTEGER NOT NULL,
    "impressions" INTEGER NOT NULL,
    "position" DOUBLE PRECISION NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'import',
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SearchConsoleDaily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SearchConsoleRow" (
    "id" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "dimension" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "key" TEXT NOT NULL,
    "clicks" INTEGER NOT NULL,
    "impressions" INTEGER NOT NULL,
    "position" DOUBLE PRECISION NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SearchConsoleRow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SearchConsoleDaily_date_idx" ON "SearchConsoleDaily"("date");

-- CreateIndex
CREATE UNIQUE INDEX "SearchConsoleDaily_channelId_date_key" ON "SearchConsoleDaily"("channelId", "date");

-- CreateIndex
CREATE INDEX "SearchConsoleRow_channelId_dimension_periodStart_periodEnd_idx" ON "SearchConsoleRow"("channelId", "dimension", "periodStart", "periodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "SearchConsoleRow_channelId_dimension_periodStart_periodEnd__key" ON "SearchConsoleRow"("channelId", "dimension", "periodStart", "periodEnd", "key");

-- AddForeignKey
ALTER TABLE "SearchConsoleDaily" ADD CONSTRAINT "SearchConsoleDaily_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SearchConsoleRow" ADD CONSTRAINT "SearchConsoleRow_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "Channel"("id") ON DELETE CASCADE ON UPDATE CASCADE;
