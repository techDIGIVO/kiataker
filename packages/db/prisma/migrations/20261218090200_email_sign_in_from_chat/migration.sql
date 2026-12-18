-- A landlord who confirmed their email with Kiana signs in to the Kiataker app with it: keep it as a
-- verified email contact point, as the chat now does for every new confirmation.
INSERT INTO "ContactPoint" ("id", "participantId", "channel", "valueHash", "valueEncrypted", "verifiedAt", "primary", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, lp."participantId", 'EMAIL'::"ContactChannel", lp."data"->>'emailHash', lp."data"->>'email',
       ((lp."data"->>'emailVerifiedAt')::timestamptz AT TIME ZONE 'UTC'), false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "LandlordProfile" lp
WHERE lp."data"->>'emailVerifiedAt' IS NOT NULL AND lp."data"->>'emailHash' IS NOT NULL AND lp."data"->>'email' IS NOT NULL
ON CONFLICT ("channel", "valueHash") DO NOTHING;
