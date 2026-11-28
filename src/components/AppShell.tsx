import { applyUpdate, isIOS, isStandalone, promptInstall, useAppShell } from "../pwa.ts";

/** "Install app" in the masthead, or how to do it on an iPhone. Gone once installed. */
export function InstallApp() {
  const { canInstall } = useAppShell();
  if (isStandalone()) return null;
  if (canInstall) {
    return (
      <div className="install">
        <button type="button" className="ghost" onClick={() => void promptInstall()}>
          Install app
        </button>
        <span>Opens from your home screen or taskbar, and records can be made without signal.</span>
      </div>
    );
  }
  if (isIOS()) {
    return (
      <p className="install">
        <span>To install it on this iPhone or iPad: tap Share, then Add to Home Screen.</span>
      </p>
    );
  }
  return null;
}

/** Shown when a new version has downloaded. It waits for the farmer, so nothing typed is lost. */
export function UpdateReady() {
  const { updateReady } = useAppShell();
  if (!updateReady) return null;
  return (
    <div className="toast">
      <span>A new version of the app is ready.</span>
      <button type="button" className="text" onClick={applyUpdate}>
        Reload
      </button>
    </div>
  );
}
