'use client';

import { create } from 'zustand';

const WIZARD_DRAFT_KEY = 'outreachflow_wizard_draft_v1';
const NOTIF_PREFS_KEY = 'outreachflow_notif_prefs_v1';

const DEFAULT_NOTIF_PREFS = {
  minToastSeverity: 'warning', // 'critical' | 'warning' | 'info'
  disabledTypes: [],
};

function readSessionDraft() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(WIZARD_DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeSessionDraft(draft) {
  if (typeof window === 'undefined') return;
  try {
    if (!draft) window.sessionStorage.removeItem(WIZARD_DRAFT_KEY);
    else window.sessionStorage.setItem(WIZARD_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // ignore storage quota errors
  }
}

function readNotifPrefs() {
  if (typeof window === 'undefined') return DEFAULT_NOTIF_PREFS;
  try {
    const raw = window.localStorage.getItem(NOTIF_PREFS_KEY);
    if (!raw) return DEFAULT_NOTIF_PREFS;
    return { ...DEFAULT_NOTIF_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_NOTIF_PREFS;
  }
}

function writeNotifPrefs(prefs) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export const useWorkspaceStore = create((set, get) => ({
  drawerOpen: false,
  setDrawerOpen: (open) => set({ drawerOpen: Boolean(open) }),

  wizardDraft: null,
  hydrateWizardDraft: () => set({ wizardDraft: readSessionDraft() }),
  loadWizardDraft: () => {
    const draft = readSessionDraft();
    set({ wizardDraft: draft });
    return draft;
  },
  saveWizardDraft: (draft) => {
    writeSessionDraft(draft);
    set({ wizardDraft: draft });
  },
  clearWizardDraft: () => {
    writeSessionDraft(null);
    set({ wizardDraft: null });
  },

  notifPrefs: DEFAULT_NOTIF_PREFS,
  hydrateNotifPrefs: () => set({ notifPrefs: readNotifPrefs() }),
  setMinToastSeverity: (minToastSeverity) => {
    const next = { ...get().notifPrefs, minToastSeverity };
    writeNotifPrefs(next);
    set({ notifPrefs: next });
  },
  toggleAlertType: (alertType) => {
    const cur = get().notifPrefs.disabledTypes || [];
    const disabledTypes = cur.includes(alertType)
      ? cur.filter((t) => t !== alertType)
      : [...cur, alertType];
    const next = { ...get().notifPrefs, disabledTypes };
    writeNotifPrefs(next);
    set({ notifPrefs: next });
  },
}));
