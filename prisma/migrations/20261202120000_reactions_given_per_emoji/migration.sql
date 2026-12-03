-- Reaction-given rewards are now per (message, reactor, emoji): every member can be paid for up to
-- N reactions on the same post. Rows from the previous version (one per message and reactor) are
-- kept with emoji '?' so they still count toward today's cap.

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ReactionGiven" (
    "messageId" TEXT NOT NULL,
    "reactorId" TEXT NOT NULL,
    "emoji" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "dayKey" TEXT NOT NULL,
    "points" REAL NOT NULL,
    "at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("messageId", "reactorId", "emoji")
);
INSERT INTO "new_ReactionGiven" ("messageId", "reactorId", "emoji", "authorId", "dayKey", "points", "at")
SELECT "messageId", "reactorId", '?', "authorId", "dayKey", "points", "at" FROM "ReactionGiven";
DROP TABLE "ReactionGiven";
ALTER TABLE "new_ReactionGiven" RENAME TO "ReactionGiven";
CREATE INDEX "ReactionGiven_messageId_reactorId_idx" ON "ReactionGiven"("messageId", "reactorId");
CREATE INDEX "ReactionGiven_reactorId_dayKey_idx" ON "ReactionGiven"("reactorId", "dayKey");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
