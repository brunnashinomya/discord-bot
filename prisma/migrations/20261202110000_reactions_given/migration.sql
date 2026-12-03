-- AlterTable
ALTER TABLE "AllTimeStats" ADD COLUMN "reactionsGiven" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "ReactionGiven" (
    "messageId" TEXT NOT NULL,
    "reactorId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "points" REAL NOT NULL,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("messageId", "reactorId")
);

-- CreateIndex
CREATE INDEX "ReactionGiven_messageId_idx" ON "ReactionGiven"("messageId");

-- CreateIndex
CREATE INDEX "ReactionGiven_reactorId_dayKey_idx" ON "ReactionGiven"("reactorId", "dayKey");
