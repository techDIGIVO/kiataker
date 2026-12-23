-- Kiana in the Kiataker app has its own switch, so the app chat can be paused without touching
-- WhatsApp. Controls fail closed when missing, so it is created here, switched on.
INSERT INTO "PlatformControl" ("id", "key", "risk", "enabled", "environment", "createdAt", "updatedAt")
VALUES (gen_random_uuid()::text, 'channel.app', 'MEDIUM'::"ControlRisk", true, 'all', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;
