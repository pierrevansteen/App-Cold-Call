// Reçoit le jeton délivré par la page /extension/connect de l'app FLUGIA.
window.addEventListener("message", (e) => {
  if (e.source !== window || e.origin !== window.location.origin) return;
  if (e.data?.type !== "FLUGIA_EXTENSION_TOKEN" || !e.data.token) return;
  chrome.storage.local.set({
    token: e.data.token,
    apiBase: e.data.apiBase,
    workspace: e.data.workspace ?? "",
    user: e.data.user ?? "",
  });
});
