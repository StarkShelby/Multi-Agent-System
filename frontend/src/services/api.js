import axios from "axios";
import { normalizeApiError } from "../utils/errorHandler";

export const API_BASE_URL = (import.meta.env.VITE_API_URL || "").replace(
  /\/+$/,
  "",
);
const TOKEN_STORAGE_KEY = "researchflow_auth_token";

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function setStoredToken(token) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage failures
  }
}

const apiClient = axios.create({
  baseURL: API_BASE_URL || "",
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
    Accept: "application/json",
  },
});

apiClient.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => {
    const contentType = response.headers?.["content-type"] || "";
    if (
      response.data !== null &&
      typeof response.data === "string" &&
      !contentType.includes("application/json")
    ) {
      return Promise.reject({
        isNormalizedError: true,
        code: "INVALID_RESPONSE_FORMAT",
        message: "Received an invalid non-JSON response from the server.",
        retryable: true,
        status: response.status,
      });
    }
    return response;
  },
  (error) => {
    const normalized = normalizeApiError(error);
    const reqUrl = error?.config?.url || "";
    const isAuthAttempt =
      reqUrl.includes("/api/auth/login") ||
      reqUrl.includes("/api/auth/register") ||
      reqUrl.includes("/api/auth/otp/") ||
      reqUrl.includes("/api/auth/oauth/");
    if (normalized.status === 401 && !isAuthAttempt) {
      setStoredToken(null);
      window.dispatchEvent(
        new CustomEvent("researchflow:unauthorized", { detail: normalized }),
      );
    }
    return Promise.reject(normalized);
  },
);

function assertValidSession(data) {
  if (!data || typeof data !== "object" || !data.id || !data.stages) {
    throw {
      isNormalizedError: true,
      code: "UNEXPECTED_RESPONSE_STRUCTURE",
      message: "Backend returned an incomplete research session payload.",
      retryable: true,
      status: 500,
    };
  }
  return data;
}

export const authApi = {
  async getProviders() {
    const { data } = await apiClient.get("/api/auth/providers", {
      timeout: 6000,
    });
    return data;
  },

  async requestOtp({ email, name }) {
    const payload = { email };
    if (name && name.trim()) payload.name = name.trim();
    const { data } = await apiClient.post("/api/auth/otp/request", payload);
    return data;
  },

  async verifyOtp({ email, code, name }) {
    const payload = { email, code };
    if (name && name.trim()) payload.name = name.trim();
    const { data } = await apiClient.post("/api/auth/otp/verify", payload);
    return data;
  },

  async startOAuth(provider) {
    const redirectTo = window.location.origin;
    const { data } = await apiClient.get(
      `/api/auth/oauth/${encodeURIComponent(provider)}/start`,
      {
        params: { redirect_to: redirectTo },
      },
    );
    return data;
  },

  async exchangeOAuthCode({ provider, code }) {
    const { data } = await apiClient.post("/api/auth/oauth/exchange", {
      provider,
      code,
    });
    return data;
  },

  async register({ name, email, password }) {
    const { data } = await apiClient.post("/api/auth/register", {
      name,
      email,
      password,
    });
    return data;
  },

  async login({ email, password }) {
    const { data } = await apiClient.post("/api/auth/login", {
      email,
      password,
    });
    return data;
  },

  async me() {
    const { data } = await apiClient.get("/api/auth/me");
    return data.user;
  },

  async logout() {
    try {
      await apiClient.post("/api/auth/logout");
    } catch {
      // Stateless logout fallback
    }
  },
};

export const researchApi = {
  async checkHealth() {
    const { data } = await apiClient.get("/api/health", { timeout: 6000 });
    if (!data || typeof data !== "object" || !data.status) {
      throw {
        isNormalizedError: true,
        code: "INVALID_HEALTH_PAYLOAD",
        message: "Health endpoint returned an unexpected format.",
        retryable: true,
        status: 500,
      };
    }
    return data;
  },

  async startResearch({ topic, maxStageTimeout }) {
    const payload = { topic };
    if (typeof maxStageTimeout === "number") {
      payload.max_stage_timeout = maxStageTimeout;
    }
    const { data } = await apiClient.post("/api/research", payload);
    return assertValidSession(data);
  },

  async getResearch(sessionId) {
    const { data } = await apiClient.get(
      `/api/research/${encodeURIComponent(sessionId)}`,
    );
    return assertValidSession(data);
  },

  async listResearch({
    limit = 50,
    offset = 0,
    status,
    savedOnly = false,
    query,
  } = {}) {
    const params = { limit, offset };
    if (status) params.status = status;
    if (savedOnly) params.saved_only = true;
    if (query) params.q = query;
    const { data } = await apiClient.get("/api/research", { params });
    if (!data || !Array.isArray(data.items)) {
      throw {
        isNormalizedError: true,
        code: "UNEXPECTED_RESPONSE_STRUCTURE",
        message: "History endpoint returned an unexpected structure.",
        retryable: true,
        status: 500,
      };
    }
    return data;
  },

  async retryResearch(sessionId, fromStage = null) {
    const body = fromStage ? { from_stage: fromStage } : {};
    const { data } = await apiClient.post(
      `/api/research/${encodeURIComponent(sessionId)}/retry`,
      body,
    );
    return assertValidSession(data);
  },

  async toggleSaved(sessionId, isSaved) {
    const { data } = await apiClient.patch(
      `/api/research/${encodeURIComponent(sessionId)}`,
      { is_saved: Boolean(isSaved) },
    );
    return assertValidSession(data);
  },

  async deleteResearch(sessionId) {
    const { data } = await apiClient.delete(
      `/api/research/${encodeURIComponent(sessionId)}`,
    );
    return data;
  },

  getEventsUrl(sessionId) {
    const prefix = API_BASE_URL || "";
    const token = getStoredToken();
    const base = `${prefix}/api/research/${encodeURIComponent(sessionId)}/events`;
    return token ? `${base}?token=${encodeURIComponent(token)}` : base;
  },
};

export default apiClient;
