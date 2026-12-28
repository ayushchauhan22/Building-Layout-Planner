import api, { setCsrfToken } from "./api";

function accept(data) {
  setCsrfToken(data.csrfToken);
  return { id: data.userId, name: data.name, email: data.email };
}

export async function signup(name, email, password) {
  return accept((await api.post("/auth/signup", { name, email, password })).data);
}

export async function login(email, password) {
  return accept((await api.post("/auth/login", { email, password })).data);
}

/** Asks the server whether the cookie is still a valid session. Rejects with 401 when it is not. */
export async function fetchCurrentUser() {
  return accept((await api.get("/auth/me")).data);
}

export async function logout() {
  try {
    await api.post("/auth/logout");
  } finally {
    setCsrfToken(null);
  }
}

export async function updateProfile(name) {
  return accept((await api.put("/auth/profile", { name })).data);
}

export async function changePassword(currentPassword, newPassword) {
  return accept((await api.put("/auth/password", { currentPassword, newPassword })).data);
}

/** Always resolves, whether or not the address has an account (the server never says). */
export async function forgotPassword(email) {
  await api.post("/auth/forgot-password", { email });
}

export async function resetPassword(token, newPassword) {
  await api.post("/auth/reset-password", { token, newPassword });
  setCsrfToken(null);
}
