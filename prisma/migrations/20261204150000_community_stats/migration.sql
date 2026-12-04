-- Community stats: joins/leaves (with the invite used), hourly activity per member and channel,
-- voice/Stage sessions and Stage events. Message text is never stored, only counts.

-- CreateTable
CREATE TABLE "MemberJoin" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "memberId" TEXT NOT NULL,
    "joinedAt" DATETIME NOT NULL,
    "inviteCode" TEXT,
    "inviterId" TEXT,
    "leftAt" DATETIME,
    "backfilled" BOOLEAN NOT NULL DEFAULT false
);

-- CreateTable
CREATE TABLE "ActivityHour" (
    "memberId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "hour" INTEGER NOT NULL,
    "messages" INTEGER NOT NULL DEFAULT 0,
    "reactionsGiven" INTEGER NOT NULL DEFAULT 0,
    "reactionsReceived" INTEGER NOT NULL DEFAULT 0,
    "commands" INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY ("memberId", "channelId", "dayKey", "hour")
);

-- CreateTable
CREATE TABLE "VoiceSession" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "memberId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "startedAt" DATETIME NOT NULL,
    "endedAt" DATETIME NOT NULL,
    "minutes" INTEGER NOT NULL DEFAULT 0,
    "speakingMinutes" INTEGER NOT NULL DEFAULT 0,
    "open" BOOLEAN NOT NULL DEFAULT true
);

-- CreateTable
CREATE TABLE "StageEvent" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "instanceId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "startedAt" DATETIME NOT NULL,
    "endedAt" DATETIME
);

-- CreateIndex
CREATE INDEX "MemberJoin_memberId_idx" ON "MemberJoin"("memberId");

-- CreateIndex
CREATE INDEX "MemberJoin_joinedAt_idx" ON "MemberJoin"("joinedAt");

-- CreateIndex
CREATE INDEX "ActivityHour_dayKey_idx" ON "ActivityHour"("dayKey");

-- CreateIndex
CREATE INDEX "VoiceSession_startedAt_idx" ON "VoiceSession"("startedAt");

-- CreateIndex
CREATE INDEX "VoiceSession_memberId_idx" ON "VoiceSession"("memberId");

-- CreateIndex
CREATE INDEX "VoiceSession_open_idx" ON "VoiceSession"("open");

-- CreateIndex
CREATE UNIQUE INDEX "StageEvent_instanceId_key" ON "StageEvent"("instanceId");

-- CreateIndex
CREATE INDEX "StageEvent_startedAt_idx" ON "StageEvent"("startedAt");
