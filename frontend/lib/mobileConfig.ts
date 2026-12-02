import { useSyncExternalStore } from 'react';
import { AppState, type NativeEventSubscription } from 'react-native';
import { API_TIMEOUT_MS, TRAFFIC_SOURCE_URL } from '../config/api';

/**
 * Which screens this build is allowed to show, and any advisory an operator has
 * published, both set from the dashboard's Mobile Control Centre.
 *
 * Served by the team's dashboard at GET /api/mobile-config. It used to be asked
 * of the corridor host, which was the dashboard until the corridor feed moved
 * behind our own backend - and that has no such route, so every switch and
 * advisory set in the dashboard was silently ignored. The dashboard writes it
 * at /dashboard/mobile; the contract lives in
 * Back-End/src/validators/mobile-config.validator.ts.
 */

const MOBILE_CONFIG_PATH = '/api/mobile-config';

export type MobileFeature = 'dashboard' | 'map' | 'community' | 'assistant' | 'alerts';
export type AdvisoryTone = 'info' | 'warning' | 'critical';

export interface MobileAdvisory {
	id: string;
	active: boolean;
	tone: AdvisoryTone;
	message: string;
}

/**
 * What is inside each tab. The keys match the screens that read them, so a
 * section can only be added here once the screen honours it.
 */
export interface MobileSections {
	dashboard: {
		statusSummary: boolean;
		segmentForecast: boolean;
		eventForecasts: boolean;
		mlHotspots: boolean;
	};
	map: { liveStatus: boolean; forecastView: boolean };
	community: { shareUpdate: boolean; reportIncident: boolean; filters: boolean };
	assistant: { quickQuestions: boolean; capabilities: boolean };
	alerts: { traffic: boolean; maintenance: boolean };
}

export interface MobileConfig {
	features: Record<MobileFeature, boolean>;
	sections: MobileSections;
	/** Every published advisory, in the order an operator arranged them. */
	advisories: MobileAdvisory[];
}

/**
 * Used until the first response arrives, and kept if that response never comes.
 * (Later failed checks keep the last good answer instead; see refreshMobileConfig.)
 *
 * Fails OPEN — every screen on, no advisory. A phone that cannot reach the
 * backend must still be a working app: failing closed would mean a flat Wi-Fi
 * moment hides the corridor map, which is the one screen a driver opened the
 * app for. The dashboard makes the same choice for the same reason, so an
 * unreachable database and an unreachable backend look identical to the user.
 */
export const DEFAULT_MOBILE_CONFIG: MobileConfig = {
	features: { dashboard: true, map: true, community: true, assistant: true, alerts: true },
	sections: {
		dashboard: {
			statusSummary: true,
			segmentForecast: true,
			eventForecasts: true,
			mlHotspots: true,
		},
		map: { liveStatus: true, forecastView: true },
		community: { shareUpdate: true, reportIncident: true, filters: true },
		assistant: { quickQuestions: true, capabilities: true },
		alerts: { traffic: true, maintenance: true },
	},
	advisories: [],
};

const FEATURE_KEYS: MobileFeature[] = ['dashboard', 'map', 'community', 'assistant', 'alerts'];
const TONES: AdvisoryTone[] = ['info', 'warning', 'critical'];

/**
 * Narrows an untrusted payload to MobileConfig, filling anything missing from
 * the defaults rather than rejecting the whole document.
 *
 * A dashboard that gains a sixth feature should not brick older builds of this
 * app: an unknown key is ignored and a missing one falls back to "on", so an
 * app released today keeps working against a backend released next term.
 */
function parseConfig(raw: unknown): MobileConfig {
	if (raw === null || typeof raw !== 'object') return DEFAULT_MOBILE_CONFIG;
	const obj = raw as Record<string, unknown>;

	const features = { ...DEFAULT_MOBILE_CONFIG.features };
	const rawFeatures = obj.features;
	if (rawFeatures !== null && typeof rawFeatures === 'object') {
		for (const key of FEATURE_KEYS) {
			const value = (rawFeatures as Record<string, unknown>)[key];
			if (typeof value === 'boolean') features[key] = value;
		}
	}

	// Same rule as features: start from the defaults and overwrite only what the
	// payload actually carries a boolean for. A tab the server has never heard
	// of keeps its local default rather than disappearing.
	const sections = {
		dashboard: { ...DEFAULT_MOBILE_CONFIG.sections.dashboard },
		map: { ...DEFAULT_MOBILE_CONFIG.sections.map },
		community: { ...DEFAULT_MOBILE_CONFIG.sections.community },
		assistant: { ...DEFAULT_MOBILE_CONFIG.sections.assistant },
		alerts: { ...DEFAULT_MOBILE_CONFIG.sections.alerts },
	};
	const rawSections = obj.sections;
	if (rawSections !== null && typeof rawSections === 'object') {
		for (const tab of FEATURE_KEYS) {
			const group = (rawSections as Record<string, unknown>)[tab];
			if (group === null || typeof group !== 'object') continue;
			const target = sections[tab] as Record<string, boolean>;
			for (const key of Object.keys(target)) {
				const value = (group as Record<string, unknown>)[key];
				if (typeof value === 'boolean') target[key] = value;
			}
		}
	}

	// An advisory with no text is never shown even if its flag says active, so a
	// half-saved row cannot push a blank card to every phone.
	const readAdvisory = (raw: unknown, fallbackId: string): MobileAdvisory | null => {
		if (raw === null || typeof raw !== 'object') return null;
		const a = raw as Record<string, unknown>;
		const message = typeof a.message === 'string' ? a.message.trim() : '';
		if (message.length === 0) return null;
		return {
			id: typeof a.id === 'string' && a.id.length > 0 ? a.id : fallbackId,
			active: a.active === true,
			tone: TONES.includes(a.tone as AdvisoryTone) ? (a.tone as AdvisoryTone) : 'info',
			message,
		};
	};

	const advisories: MobileAdvisory[] = [];
	if (Array.isArray(obj.advisories)) {
		obj.advisories.forEach((raw, i) => {
			const parsed = readAdvisory(raw, `advisory-${i}`);
			if (parsed !== null) advisories.push(parsed);
		});
	} else {
		// A server older than the list sends a single `advisory` instead.
		const legacy = readAdvisory(obj.advisory, 'legacy');
		if (legacy !== null) advisories.push(legacy);
	}

	return { features, sections, advisories };
}

/**
 * One request to the dashboard. Null when it could not be read, so a caller
 * can tell "the operator switched everything on" apart from "no answer".
 */
async function requestMobileConfig(signal?: AbortSignal): Promise<MobileConfig | null> {
	const url = `${TRAFFIC_SOURCE_URL}${MOBILE_CONFIG_PATH}`;

	// A dead host does not refuse the connection, it just never answers; without
	// our own deadline the app would sit on the splash screen waiting for the
	// platform default.
	const timeoutController = new AbortController();
	const timeoutId = setTimeout(() => timeoutController.abort(), API_TIMEOUT_MS);
	const onCallerAbort = (): void => timeoutController.abort();
	signal?.addEventListener('abort', onCallerAbort);

	try {
		const response = await fetch(url, { signal: timeoutController.signal });
		if (!response.ok) return null;
		const body = (await response.json()) as { success?: boolean; data?: unknown };
		if (body?.success !== true) return null;
		return parseConfig(body.data);
	} catch {
		// Deliberately swallowed. There is no screen on which an
		// operator-configuration error would mean anything to the user.
		return null;
	} finally {
		clearTimeout(timeoutId);
		signal?.removeEventListener('abort', onCallerAbort);
	}
}

/** One read, failing open: every failure means "everything on". */
export async function fetchMobileConfig(signal?: AbortSignal): Promise<MobileConfig> {
	return (await requestMobileConfig(signal)) ?? DEFAULT_MOBILE_CONFIG;
}

export interface UseMobileConfigResult {
	config: MobileConfig;
	/** False until the first answer (or its failure) has landed. */
	ready: boolean;
}

/* -- One copy for the whole app -------------------------------------------
 *
 * The tab bar, every tab and the alerts provider all read this. They used to
 * fetch it once each on mount, so a switch flipped in the Mobile Control
 * Centre only reached a phone after the app was closed and opened again. Now
 * there is one shared copy, checked again:
 *   - every POLL_MS while the app is on screen,
 *   - whenever the app comes back to the foreground,
 *   - on pull-to-refresh (refreshMobileConfig).
 *
 * A tab switched off while someone is on it is hidden, and the tab navigator
 * moves them to the first tab still on (expo-router's `hidden` option), so a
 * mid-session change never leaves a blank or broken screen.
 */

/** Short enough that an operator watching a phone sees the change. */
const POLL_MS = 30_000;
/** Coming back to the app twice in a second should not ask twice. */
const MIN_GAP_MS = 5_000;

let snapshot: UseMobileConfigResult = { config: DEFAULT_MOBILE_CONFIG, ready: false };
let snapshotKey = JSON.stringify(DEFAULT_MOBILE_CONFIG);
const listeners = new Set<() => void>();
let inFlight: Promise<void> | null = null;
let lastAttemptAt = 0;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let appStateSubscription: NativeEventSubscription | null = null;

/**
 * Asks the dashboard again now. Resolves once the answer has been applied.
 *
 * A failed check keeps the last good answer. The very first one still fails
 * open (the defaults), but a dropped request later must not switch back on a
 * tab an operator turned off.
 */
export function refreshMobileConfig(): Promise<void> {
	if (inFlight !== null) return inFlight;
	lastAttemptAt = Date.now();
	inFlight = requestMobileConfig()
		.then((next) => {
			const config = next ?? snapshot.config;
			const key = JSON.stringify(config);
			// Only a real change re-renders: the same answer every 30 seconds
			// keeps the same object, so screens memoised on it stay put.
			const sameContent = key === snapshotKey;
			if (sameContent && snapshot.ready) return;
			snapshotKey = key;
			snapshot = { config: sameContent ? snapshot.config : config, ready: true };
			listeners.forEach((listener) => listener());
		})
		.finally(() => {
			inFlight = null;
		});
	return inFlight;
}

function refreshIfStale(): void {
	if (Date.now() - lastAttemptAt >= MIN_GAP_MS) void refreshMobileConfig();
}

function startWatching(): void {
	refreshIfStale();
	pollTimer = setInterval(() => {
		if (AppState.currentState === 'active') void refreshMobileConfig();
	}, POLL_MS);
	appStateSubscription = AppState.addEventListener('change', (state) => {
		if (state === 'active') refreshIfStale();
	});
}

function stopWatching(): void {
	if (pollTimer !== null) clearInterval(pollTimer);
	pollTimer = null;
	appStateSubscription?.remove();
	appStateSubscription = null;
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	if (listeners.size === 1) startWatching();
	return () => {
		listeners.delete(listener);
		if (listeners.size === 0) stopWatching();
	};
}

function getSnapshot(): UseMobileConfigResult {
	return snapshot;
}

/** The operator's current settings, kept up to date while the app is open. */
export function useMobileConfig(): UseMobileConfigResult {
	return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
