import { Events } from 'bf6-portal-utils/events/index.ts';
import { Timers } from 'bf6-portal-utils/timers/index.ts';
import { MultiClickDetector } from 'bf6-portal-utils/multi-click-detector/index.ts';

import { DebugTool } from './debug-tool/index.ts';
import { getPlayerStateVectorString } from './helpers/index.ts';
import { DualStrike } from './dual-strike/index.ts';

// ── Debug ──────────────────────────────────────────────────────

const DEBUG = true;

// ── Positions des zones de capture ────────────────────────────
//
// Remplacez ces coordonnees par les positions reelles sur votre map.
// Pour les trouver : activez DEBUG, deployez l'admin et lisez les
// valeurs affichees dans le staticLog (lignes 1 et 2).

const ZONE_A: DualStrike.ZonePositions['zoneA'] = {
    x: 342.17, y: 65.57, z: 72.12,
    orientation: 45,
};

const ZONE_B: DualStrike.ZonePositions['zoneB'] = {
    x: 335.05, y: 65.77, z: 111.93,
    orientation: 90,
};

// Zone C — a definir sur la map (zone centrale ou flanc strategique)
const ZONE_C: DualStrike.ZonePositions['zoneC'] = {
    x: 338.60, y: 65.67, z: 92.00,
    orientation: 0,
};

// ── Admin / telemetrie ─────────────────────────────────────────

let adminDebugTool: DebugTool | undefined;
let telemetryInterval: number | undefined;

function createAdminDebugTool(player: mod.Player): void {
    if (!DEBUG || mod.GetObjId(player) !== 0) return;

    const debugToolOptions: DebugTool.Options = {
        staticLogger:  { visible: true },
        dynamicLogger: { visible: true, width: 700, height: 800 },
        debugMenu:     { visible: false },
    };

    adminDebugTool = new DebugTool(player, debugToolOptions);

    new MultiClickDetector(player, () => {
        adminDebugTool?.showDebugMenu();
    });

    adminDebugTool?.addDebugMenuButton(
        mod.Message(mod.stringkeys.template.debug.buttons.toggleTeam),
        () => {
            adminDebugTool?.dynamicLog(`Toggling team`);
            mod.SetTeam(player, mod.GetTeam(mod.GetObjId(mod.GetTeam(player)) === 1 ? 2 : 1));
        },
    );

    adminDebugTool?.addDebugMenuButton(
        mod.Message(mod.stringkeys.template.debug.buttons.flipTeams),
        () => {
            adminDebugTool?.dynamicLog(`Flipping teams`);
            mod.SwitchTeams(mod.GetTeam(1), mod.GetTeam(2));
        },
    );

    adminDebugTool?.staticLog(`Triple-click interact to open debug menu.`, 0);

    const logger = (text: string) => adminDebugTool?.dynamicLog(text);
    DualStrike.setLogging(logger, DualStrike.LogLevel.Debug);
}

function destroyAdminDebugTool(playerId: number): void {
    if (!DEBUG || playerId !== 0) return;
    Timers.clearInterval(telemetryInterval);
    adminDebugTool?.destroy();
    telemetryInterval = undefined;
    adminDebugTool    = undefined;
}

function showTelemetry(player: mod.Player): void {
    if (!DEBUG || mod.GetObjId(player) !== 0) return;

    telemetryInterval = Timers.setInterval(() => {
        adminDebugTool?.staticLog(
            `Position: ${getPlayerStateVectorString(player, mod.SoldierStateVector.GetPosition)}`,
            1,
        );
        adminDebugTool?.staticLog(
            `Facing: ${getPlayerStateVectorString(player, mod.SoldierStateVector.GetFacingDirection)}`,
            2,
        );
    }, 1_000);
}

function stopTelemetry(player: mod.Player): void {
    if (!DEBUG || mod.GetObjId(player) !== 0) return;
    Timers.clearInterval(telemetryInterval);
}

Events.OnPlayerJoinGame.subscribe(createAdminDebugTool);
Events.OnPlayerDeployed.subscribe(showTelemetry);
Events.OnPlayerUndeploy.subscribe(stopTelemetry);
Events.OnPlayerLeaveGame.subscribe(destroyAdminDebugTool);

// ── Demarrage ──────────────────────────────────────────────────

Events.OnGameModeStarted.subscribe(() => {
    DualStrike.start({
        zonePositions: { zoneA: ZONE_A, zoneB: ZONE_B, zoneC: ZONE_C },
    });
});
