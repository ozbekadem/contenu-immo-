// Installation de MyPinMap comme application (icône sur l'écran d'accueil, le Dock ou la barre des tâches).
let deferred = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; });
window.addEventListener('appinstalled', () => { deferred = null; });

export function installInfo() {
  const ua = navigator.userAgent;
  const installed = matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: minimal-ui)').matches || navigator.standalone === true;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const macSafari = !ios && /Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua);
  return { installed, canPrompt: Boolean(deferred), ios, macSafari, secure: window.isSecureContext };
}

export async function promptInstall() {
  if (!deferred) return false;
  deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  return outcome === 'accepted';
}

export function installHtml() {
  const i = installInfo();
  if (i.installed) return '<p class="field-hint" style="margin:0">✔ MyPinMap est ouvert comme application sur cet appareil.</p>';
  if (i.ios) return `<p class="field-hint" style="margin:0">Dans Safari : touchez <b>Partager</b> (carré avec une flèche vers le haut),
    puis <b>Sur l’écran d’accueil</b>, puis <b>Ajouter</b>. Ouvrez ensuite MyPinMap depuis son icône et connectez-vous une fois.</p>`;
  if (i.canPrompt) return '<button type="button" class="btn btn-secondary" data-act="install">Installer MyPinMap sur cet ordinateur</button>';
  if (i.macSafari) return '<p class="field-hint" style="margin:0">Dans Safari : menu <b>Fichier › Ajouter au Dock…</b>, puis <b>Ajouter</b>.</p>';
  if (!i.secure) return '<p class="field-hint" style="margin:0">L’installation sera proposée sur la version en ligne (adresse en https://).</p>';
  return '<p class="field-hint" style="margin:0">Avec Chrome ou Edge : icône d’installation à droite de la barre d’adresse, ou menu <b>⋮ › Installer MyPinMap</b> (Edge : <b>… › Applications › Installer ce site en tant qu’application</b>).</p>';
}
