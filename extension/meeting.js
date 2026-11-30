// Détecte la fin d'une réunion (Meet, Teams, Zoom web) : le bouton « Quitter / Raccrocher »
// disparaît après avoir été présent. Le service worker arrête alors l'enregistrement et l'envoie.
const LEAVE = /(leave|quitter|raccrocher|hang ?up|end call|terminer l.appel|verlaten|ophangen|salir|colgar)/i;

function leaveButtonPresent() {
  const els = document.querySelectorAll('button, [role="button"]');
  for (const el of els) {
    const label = `${el.getAttribute("aria-label") ?? ""} ${el.getAttribute("data-tid") ?? ""} ${el.id ?? ""}`;
    if (LEAVE.test(label) || el.id === "hangup-button") return true;
  }
  return false;
}

let seen = false;
let missing = 0;
setInterval(() => {
  if (leaveButtonPresent()) {
    seen = true;
    missing = 0;
  } else if (seen && ++missing === 3) {
    // ~6 s sans bouton « Quitter » après l'avoir vu : la réunion est terminée
    chrome.runtime.sendMessage({ type: "meetingEnded" }).catch(() => {});
    seen = false;
  }
}, 2000);
