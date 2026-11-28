document.getElementById("ok").onclick = async () => {
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop());
    document.getElementById("msg").textContent = "C'est bon ! Retournez sur votre réunion et cliquez sur FLUGIA.";
  } catch {
    document.getElementById("msg").textContent = "Accès refusé. Vous pourrez enregistrer sans micro.";
  }
};
