export {};

export type AppRole = "admin" | "user";

declare global {
  interface CustomJwtSessionClaims {
    role?: AppRole;
    metadata?: {
      role?: AppRole;
    };
  }
}
