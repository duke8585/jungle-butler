import { z } from "zod";

export const USER_ID_PATTERN = "[a-z][a-z0-9-]{0,31}";

export const UserSchema = z.string().regex(new RegExp(`^${USER_ID_PATTERN}$`), "Expected a user id");
export type User = z.infer<typeof UserSchema>;
