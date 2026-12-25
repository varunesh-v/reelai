"use client";

const REEL_LAYOUT_CSS = `
.reel-stage {
  padding: 6px 12px 75px;
}
.reel-grid {
  display: flex;
  height: 100%;
  width: 100%;
  max-width: 1100px;
  align-items: center;
  justify-content: center;
}
.reel-card {
  position: relative;
  margin-left: auto;
  margin-right: auto;
  height: 100%;
  width: 100%;
  max-width: 430px;
  overflow: hidden;
  border-radius: 22px;
}
.reel-desktop-only {
  display: none;
}
.reel-mobile-only {
  display: block;
}
.reel-nav-dock {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 8px;
  z-index: 30;
  margin-left: auto;
  margin-right: auto;
  width: calc(100% - 24px);
  max-width: 430px;
  pointer-events: none;
}
.reel-single-header {
  max-width: 430px;
}
.reel-action-col {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.reel-action-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  width: 44px;
}
.reel-action-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 9999px;
}
@media (min-width: 1024px) {
  .reel-stage {
    padding: 8px 24px 66px;
  }
  .reel-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 430px) minmax(0, 1fr);
    align-items: end;
    gap: 1.75rem;
  }
  .reel-desktop-only {
    display: flex;
  }
  .reel-mobile-only {
    display: none;
  }
  .reel-action-col {
    gap: 18px;
  }
  .reel-single-header {
    max-width: 1100px;
    padding-left: 24px;
    padding-right: 24px;
  }
}
`;

/**
 * Ships critical responsive reel geometry inline with React JS so live browser
 * tabs updating via Next.js Fast Refresh never wait on cached stylesheet chunks.
 */
export function ReelLayoutStyles() {
  return <style>{REEL_LAYOUT_CSS}</style>;
}
