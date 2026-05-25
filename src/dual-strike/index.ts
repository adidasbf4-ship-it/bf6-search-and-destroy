import { Clocks }  from 'bf6-portal-utils/clocks/index.ts';
import { Events }  from 'bf6-portal-utils/events/index.ts';
import { Logging } from 'bf6-portal-utils/logging/index.ts';
import { SolidUI } from 'bf6-portal-utils/solid-ui/index.ts';
import { Timers }  from 'bf6-portal-utils/timers/index.ts';

import { ForceDeploymentManager, SelfDeploymentManager } from '../search-and-destroy/deployment-manager.ts';
import { Scoreboard } from '../search-and-destroy/scoreboard.ts';
import { Soldier }    from '../search-and-destroy/soldier.ts';
import { Unit }       from '../search-and-destroy/unit.ts';

import { CaptureZone } from './capture-zone.ts';
import { PlayerUI }    from './player-ui.ts';
import { Round }       from './round.ts';

export namespace DualStrike {

    // #region Constants

    const FORCE_DEPLOY          = true;
    const ROUNDS_TO_WIN         = 6;      // premier a 6 victoires de manche (meilleur des 11)
    const HALFTIME_AT_ROUND     = 6;      // changement de cotes avant la manche 6
    const RESTART_DELAY_S       = 8;      // delai entre les manches (secondes)
    const GAME_START_INFO_S     = 20;
    const ROUND_START_INFO_S    = 10;
    const ROUND_END_INFO_S      = 8;
    const GAME_END_INFO_S       = 10;
    const MAX_PLAYERS_PER_UNIT  = 4;      // 4v4

    // #endregion

    // #region Logging

    const logger = new Logging('DS');

    CaptureZone.setLogger(logger);
    Soldier.setLogger(logger);
    Unit.setLogger(logger);
    Round.setLogger(logger);
    PlayerUI.setLogger(logger);

    export const LogLevel = Logging.LogLevel;

    export function setLogging(
        log?: (text: string) => Promise<void> | void,
        logLevel?: Logging.LogLevel,
        includeError?: boolean,
    ): void {
        logger.setLogging(log, logLevel, includeError);
    }

    // #endregion

    // #region Types

    export type ZonePositions = {
        zoneA: CaptureZone.Position;
        zoneB: CaptureZone.Position;
        zoneC: CaptureZone.Position;
    };

    export type Options = {
        zonePositions: ZonePositions;
    };

    export type State = {
        gameStarted:              boolean;
        roundStarted:             boolean;
        roundDeploymentReleased:  boolean;
        roundEnded:               boolean;
        gameEnded:                boolean;
        resetting:                boolean;
        winningUnitName?:         string;
        winCondition?:            Round.WinCondition;
        currentRoundId:           number;
        scores:                   Record<string, number>;
        tickets:                  Record<string, number>;
        activePlayers:            Record<string, number>;
        playerMap:                Record<number, string | undefined>;
        teamIds:                  Record<string, number>;
        zoneAPercent:             number;
        zoneBPercent:             number;
        zoneCPercent:             number;
        zoneAOwner:               0 | 1 | 2;
        zoneBOwner:               0 | 1 | 2;
        zoneCOwner:               0 | 1 | 2;
        zoneACapturingTeam:       0 | 1 | 2;
        zoneBCapturingTeam:       0 | 1 | 2;
        zoneCCapturingTeam:       0 | 1 | 2;
        zoneAContested:           boolean;
        zoneBContested:           boolean;
        zoneCContested:           boolean;
        clock:                    number;
    };

    // #endregion

    // #region Units & State

    const ALPHA_UNIT = new Unit('Alpha', 1, {
        onSoldierStateChange: (soldier) => _handleSoldierStateChange(ALPHA_UNIT, soldier),
    });

    const BRAVO_UNIT = new Unit('Bravo', 2, {
        onSoldierStateChange: (soldier) => _handleSoldierStateChange(BRAVO_UNIT, soldier),
    });

    const gameOptions: Options = {
        zonePositions: {
            zoneA: { x: 0, y: 0, z: 0 },
            zoneB: { x: 0, y: 0, z: 0 },
            zoneC: { x: 0, y: 0, z: 0 },
        },
    };

    const [gameState, setGameState] = SolidUI.createStore<State>({
        gameStarted:             false,
        roundStarted:            false,
        roundDeploymentReleased: false,
        roundEnded:              false,
        gameEnded:               false,
        resetting:               false,
        winningUnitName:         undefined,
        winCondition:            undefined,
        currentRoundId:          0,
        scores:       { [ALPHA_UNIT.name]: 0, [BRAVO_UNIT.name]: 0 },
        tickets:      { [ALPHA_UNIT.name]: Round.INITIAL_TICKETS, [BRAVO_UNIT.name]: Round.INITIAL_TICKETS },
        activePlayers:{ [ALPHA_UNIT.name]: 0, [BRAVO_UNIT.name]: 0 },
        playerMap:    {},
        teamIds:      { [ALPHA_UNIT.name]: ALPHA_UNIT.teamId, [BRAVO_UNIT.name]: BRAVO_UNIT.teamId },
        zoneAPercent:       0,
        zoneBPercent:       0,
        zoneCPercent:       0,
        zoneAOwner:         0,
        zoneBOwner:         0,
        zoneCOwner:         0,
        zoneACapturingTeam: 0,
        zoneBCapturingTeam: 0,
        zoneCCapturingTeam: 0,
        zoneAContested:     false,
        zoneBContested:     false,
        zoneCContested:     false,
        clock:              0,
    });

    PlayerUI.setGameState(gameState);
    PlayerUI.setGameOptions(gameOptions);

    const deploymentManager = FORCE_DEPLOY
        ? new ForceDeploymentManager(logger)
        : new SelfDeploymentManager(logger);

    let _halftimeDone = false;

    // #endregion

    // #region Handlers internes

    function _handleSoldierStateChange(unit: Unit, soldier: Soldier): void {
        if (soldier.state === Soldier.State.Joined) {
            setGameState((s) => { s.playerMap[soldier.playerId] = unit.name; });
        }
        if (soldier.state === Soldier.State.Left) {
            setGameState((s) => { s.playerMap[soldier.playerId] = undefined; });
        }
        setGameState((s) => { s.activePlayers[unit.name] = unit.activeSoldiers.length; });
    }

    function _updateClock(seconds: number): void {
        setGameState((s) => { s.clock = seconds; });
    }

    function _getUnitByTeamId(teamId: 1 | 2): Unit {
        return teamId === 1 ? ALPHA_UNIT : BRAVO_UNIT;
    }

    // #endregion

    // #region API publique

    export function start(options: Options): void {
        if (gameState.gameStarted) return;

        gameOptions.zonePositions = options.zonePositions;

        new Scoreboard();

        setGameState((s) => { s.gameStarted = true; });

        logger.log(`DUALSTRIKE demarre dans ${GAME_START_INFO_S}s...`, LogLevel.Info);

        const startClock = new Clocks.CountDownClock(GAME_START_INFO_S, {
            onComplete: () => {
                PlayerUI.deleteGameStartUIs();
                _handleNewRound();
            },
            onSecond: _updateClock,
        });

        startClock.start();
    }

    // #endregion

    // #region Nouvelle manche

    function _handleNewRound(): void {
        const roundId = gameState.currentRoundId + 1;

        setGameState((s) => {
            s.currentRoundId             = roundId;
            s.roundStarted               = false;
            s.roundDeploymentReleased    = false;
            s.roundEnded                 = false;
            s.resetting                  = false;
            s.winningUnitName            = undefined;
            s.winCondition               = undefined;
            s.tickets[ALPHA_UNIT.name]   = Round.INITIAL_TICKETS;
            s.tickets[BRAVO_UNIT.name]   = Round.INITIAL_TICKETS;
            s.zoneAPercent       = 0; s.zoneBPercent       = 0; s.zoneCPercent       = 0;
            s.zoneAOwner         = 0; s.zoneBOwner         = 0; s.zoneCOwner         = 0;
            s.zoneACapturingTeam = 0; s.zoneBCapturingTeam = 0; s.zoneCCapturingTeam = 0;
            s.zoneAContested     = false; s.zoneBContested  = false; s.zoneCContested = false;
        });

        logger.log(`Manche ${roundId} — ecran d info (${ROUND_START_INFO_S}s)`, LogLevel.Info);

        const infoCountdown = new Clocks.CountDownClock(ROUND_START_INFO_S, {
            onComplete: () => {
                setGameState((s) => { s.roundStarted = true; });
                _startRound();
            },
            onSecond: _updateClock,
        });

        infoCountdown.start();
    }

    function _startRound(): void {
        const round = new Round({
            unitA:            ALPHA_UNIT,
            unitB:            BRAVO_UNIT,
            zoneAPosition:    gameOptions.zonePositions.zoneA,
            zoneBPosition:    gameOptions.zonePositions.zoneB,
            zoneCPosition:    gameOptions.zonePositions.zoneC,
            deploymentManager,

            onRoundEnd: () => _handleRoundEnd(round),

            onTicketLost: (team, remaining) => {
                const unit = _getUnitByTeamId(team);
                setGameState((s) => { s.tickets[unit.name] = remaining; });
            },

            onZoneCaptured: (zone, team) => {
                if (zone === 'A')      setGameState((s) => { s.zoneAOwner = team; s.zoneAPercent = 100; s.zoneACapturingTeam = team; s.zoneAContested = false; });
                else if (zone === 'B') setGameState((s) => { s.zoneBOwner = team; s.zoneBPercent = 100; s.zoneBCapturingTeam = team; s.zoneBContested = false; });
                else                   setGameState((s) => { s.zoneCOwner = team; s.zoneCPercent = 100; s.zoneCCapturingTeam = team; s.zoneCContested = false; });
            },

            onZoneNeutralized: (zone) => {
                if (zone === 'A')      setGameState((s) => { s.zoneAOwner = 0; s.zoneAPercent = 0; s.zoneACapturingTeam = 0; });
                else if (zone === 'B') setGameState((s) => { s.zoneBOwner = 0; s.zoneBPercent = 0; s.zoneBCapturingTeam = 0; });
                else                   setGameState((s) => { s.zoneCOwner = 0; s.zoneCPercent = 0; s.zoneCCapturingTeam = 0; });
            },

            onZoneContested: (zone) => {
                if (zone === 'A')      setGameState((s) => { s.zoneAContested = true; });
                else if (zone === 'B') setGameState((s) => { s.zoneBContested = true; });
                else                   setGameState((s) => { s.zoneCContested = true; });
            },

            onZoneCapturing: (zone, team, percent) => {
                if (zone === 'A')      setGameState((s) => { s.zoneAPercent = percent; s.zoneACapturingTeam = team; s.zoneAContested = false; });
                else if (zone === 'B') setGameState((s) => { s.zoneBPercent = percent; s.zoneBCapturingTeam = team; s.zoneBContested = false; });
                else                   setGameState((s) => { s.zoneCPercent = percent; s.zoneCCapturingTeam = team; s.zoneCContested = false; });
            },

            onDeploymentReleased: () => {
                setGameState((s) => { s.roundDeploymentReleased = true; });
            },

            onDeployCountdownSecond: _updateClock,
        });

        round.start();
    }

    // #endregion

    // #region Fin de manche

    function _handleRoundEnd(round: Round): void {
        const winningUnit = round.winningUnit!;
        const score       = gameState.scores[winningUnit.name] + 1;

        setGameState((s) => {
            s.scores[winningUnit.name] = score;
            s.roundEnded               = true;
            s.winningUnitName          = winningUnit.name;
            s.winCondition             = round.winCondition;
        });

        logger.log(
            `${winningUnit.name} gagne la manche ${gameState.currentRoundId} (score: ${score})`,
            LogLevel.Info,
        );

        // Victoire du match ?
        if (score >= ROUNDS_TO_WIN) {
            return _handleGameEnd(winningUnit);
        }

        // Ecran de fin de manche, puis transition.
        const roundEndClock = new Clocks.CountDownClock(ROUND_END_INFO_S, {
            onComplete: () => {
                setGameState((s) => { s.resetting = true; });

                const nextRoundId = gameState.currentRoundId + 1;
                const isHalftime  = nextRoundId === HALFTIME_AT_ROUND && !_halftimeDone;

                if (isHalftime) {
                    _halftimeDone = true;
                    logger.log(`MI-TEMPS — changement de cotes`, LogLevel.Info);

                    Timers.setTimeout(async () => {
                        await Unit.flipTeams(ALPHA_UNIT.teamId, BRAVO_UNIT.teamId);

                        setGameState((s) => {
                            s.teamIds[ALPHA_UNIT.name] = ALPHA_UNIT.teamId;
                            s.teamIds[BRAVO_UNIT.name] = BRAVO_UNIT.teamId;
                        });

                        _handleNewRound();
                    }, RESTART_DELAY_S * 1_000);
                } else {
                    Timers.setTimeout(() => { _handleNewRound(); }, RESTART_DELAY_S * 1_000);
                }
            },
            onSecond: _updateClock,
        });

        roundEndClock.start();
    }

    // #endregion

    // #region Fin de match

    function _handleGameEnd(winner: Unit): void {
        const loser   = winner === ALPHA_UNIT ? BRAVO_UNIT : ALPHA_UNIT;
        const wScore  = gameState.scores[winner.name];
        const lScore  = gameState.scores[loser.name];

        setGameState((s) => {
            s.gameEnded       = true;
            s.winningUnitName = winner.name;
            s.winCondition    = undefined;
        });

        logger.log(`${winner.name} remporte le match ${wScore} - ${lScore} !`, LogLevel.Info);

        const gameEndClock = new Clocks.CountDownClock(GAME_END_INFO_S, {
            onComplete: () => { mod.EndGameMode(winner.team); },
            onSecond:   _updateClock,
        });

        gameEndClock.start();
    }

    // #endregion

    // #region Rejoindre / quitter

    type Spectator = { player: mod.Player; playerId: number };
    const spectators: Spectator[] = [];

    function _removeSpectator(playerId: number): boolean {
        const idx = spectators.findIndex((s) => s.playerId === playerId);
        if (idx === -1) return false;
        spectators.splice(idx, 1);
        return true;
    }

    function _placePlayer(player: mod.Player): boolean {
        const playerId = mod.GetObjId(player);
        const teamId   = mod.GetObjId(mod.GetTeam(player));

        if (teamId === ALPHA_UNIT.teamId || teamId === BRAVO_UNIT.teamId) return true;

        const smallest = ALPHA_UNIT.soldierCount <= BRAVO_UNIT.soldierCount ? ALPHA_UNIT : BRAVO_UNIT;

        if (smallest.soldierCount < MAX_PLAYERS_PER_UNIT) {
            logger.log(`P-${playerId} place dans ${smallest.name}`, LogLevel.Info);
            mod.SetTeam(player, smallest.team);
            return true;
        }

        return false;
    }

    function _setupPlayer(player: mod.Player): void {
        Timers.setTimeout(() => {
            deploymentManager.handlePlayerJoinGame(player);
            Unit.handlePlayerJoinGame(player);
            PlayerUI.handlePlayerJoinGame(player);
        }, 3_000);
    }

    Events.OnPlayerJoinGame.subscribe((player: mod.Player) => {
        if (_placePlayer(player)) return _setupPlayer(player);

        if (!spectators.length) {
            mod.DisablePlayerJoin();
            logger.log(`Serveur plein — rejoindre desactive`, LogLevel.Info);
        }

        mod.EnablePlayerDeploy(player, false);
        spectators.push({ player, playerId: mod.GetObjId(player) });
    });

    Events.OnPlayerLeaveGame.subscribe((playerId: number) => {
        if (_removeSpectator(playerId)) return;

        Soldier.handlePlayerLeaveGame(playerId);
        PlayerUI.handlePlayerLeaveGame(playerId);

        const next = spectators.shift();
        if (next && _placePlayer(next.player)) _setupPlayer(next.player);
    });

    // #endregion
}
