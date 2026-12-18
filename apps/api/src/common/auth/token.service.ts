import { Injectable } from "@nestjs/common";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { env } from "../config/env.js";

export interface AccessClaims {
  sub: string; // participantId
  kind: "LANDLORD" | "REPRESENTATIVE" | "PROVIDER_USER" | "STAFF";
  /**
   * Session id. The guard validates it on every request so a revoked session
   * (remote "Sign out this device") stops working at once, not when the access
   * token happens to expire (SI-APP-08).
   */
  sid?: string;
  stepUp?: boolean;
}

@Injectable()
export class TokenService {
  signAccess(claims: AccessClaims): string {
    return jwt.sign(claims, env.JWT_ACCESS_SECRET, { expiresIn: env.ACCESS_TOKEN_TTL });
  }
  /** Each refresh token carries a unique `jti` so a rotated token is distinct from the one it replaced. */
  signRefresh(sub: string): string {
    return jwt.sign({ sub, t: "refresh", jti: randomUUID() }, env.JWT_REFRESH_SECRET, {
      expiresIn: env.REFRESH_TOKEN_TTL,
    });
  }
  verifyAccess(token: string): AccessClaims {
    return jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessClaims;
  }
  verifyRefresh(token: string): { sub: string; jti?: string } {
    return jwt.verify(token, env.JWT_REFRESH_SECRET) as { sub: string; jti?: string };
  }
}
