export interface SessionUser {
  id: string;
  name: string;
  email: string;
  email_verified_at: Date | null;
  suspended_at: Date | null;
  created_at: Date;
  token_version: number;
}

export type AppVariables = {
  userId: string;
  user: SessionUser;
};
