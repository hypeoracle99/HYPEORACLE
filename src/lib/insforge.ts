import { createClient } from "@supabase/supabase-js";

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://aknoetevdsntxwpkdfuh.supabase.co";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "sb_publishable_XJVHzMm9-auNPh_DqeCn-w_C4siXtLq";
export const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY || "";

export const INSFORGE_CONFIG = {
  baseUrl: SUPABASE_URL,
  anonKey: SUPABASE_ANON_KEY,
};

let serverClient: any = null;

export function createInsforgeServerClient(options?: { accessToken?: string; useSecretKey?: boolean }) {
  const key = options?.useSecretKey ? SUPABASE_SECRET_KEY : SUPABASE_ANON_KEY;
  const supabase = createClient(SUPABASE_URL, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      headers: options?.accessToken ? { Authorization: `Bearer ${options.accessToken}` } : {},
    },
  });

  const authAdapter = {
    ...supabase.auth,
    signInWithPassword: async ({ email, password }: any) => {
      const res = await supabase.auth.signInWithPassword({ email, password });
      return {
        data: {
          accessToken: res.data?.session?.access_token,
          refreshToken: res.data?.session?.refresh_token,
          user: res.data?.user,
        },
        error: res.error ? { message: res.error.message, statusCode: res.error.status } : null,
      };
    },
    signUp: async ({ email, password, name }: any) => {
      const res = await supabase.auth.signUp({
        email,
        password,
        options: { data: { name } },
      });
      return {
        data: {
          user: res.data?.user,
          accessToken: res.data?.session?.access_token,
          refreshToken: res.data?.session?.refresh_token,
          requireEmailVerification: !res.data?.session,
        },
        error: res.error ? { message: res.error.message } : null,
      };
    },
    verifyEmail: async ({ email, otp }: any) => {
      const res = await supabase.auth.verifyOtp({ email, token: otp, type: "signup" });
      return {
        data: {
          accessToken: res.data?.session?.access_token,
          refreshToken: res.data?.session?.refresh_token,
        },
        error: res.error ? { message: res.error.message } : null,
      };
    },
    resendVerificationEmail: async ({ email }: any) => {
      return await supabase.auth.resend({ type: "signup", email });
    },
    sendResetPasswordEmail: async ({ email }: any) => {
      return await supabase.auth.resetPasswordForEmail(email);
    },
    exchangeResetPasswordToken: async ({ email, code }: any) => {
      const res = await supabase.auth.verifyOtp({ email, token: code, type: "recovery" });
      return {
        data: { token: res.data?.session?.access_token },
        error: res.error ? { message: res.error.message } : null,
      };
    },
    resetPassword: async ({ newPassword }: any) => {
      const res = await supabase.auth.updateUser({ password: newPassword });
      return { error: res.error ? { message: res.error.message } : null };
    },
    signInWithOAuth: async (opts: any) => {
      const res = await supabase.auth.signInWithOAuth({
        provider: opts.provider,
        options: { redirectTo: opts.redirectTo },
      });
      return {
        data: { url: res.data?.url, codeVerifier: undefined },
        error: res.error ? { message: res.error.message } : null,
      };
    },
    exchangeOAuthCode: async (code: string) => {
      const res = await supabase.auth.exchangeCodeForSession(code);
      return {
        data: {
          accessToken: res.data?.session?.access_token,
          refreshToken: res.data?.session?.refresh_token,
        },
        error: res.error ? { message: res.error.message } : null,
      };
    },
    signOut: async () => {
      return await supabase.auth.signOut();
    },
    getCurrentUser: async () => {
      const res = await supabase.auth.getUser(options?.accessToken);
      return {
        data: { user: res.data?.user },
        error: res.error ? { message: res.error.message } : null,
      };
    },
    refreshSession: async ({ refreshToken }: any) => {
      const res = await supabase.auth.refreshSession({ refresh_token: refreshToken });
      return {
        data: {
          user: res.data?.user,
          accessToken: res.data?.session?.access_token,
          refreshToken: res.data?.session?.refresh_token,
        },
        error: res.error ? { message: res.error.message } : null,
      };
    },
  };

  return new Proxy(supabase, {
    get(target: any, prop: string | symbol, receiver: any) {
      if (prop === "database") {
        return target;
      }
      if (prop === "auth") {
        return authAdapter;
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

export function getInsforgeServerClient() {
  if (!serverClient) {
    serverClient = createInsforgeServerClient({ useSecretKey: true });
  }
  return serverClient;
}
