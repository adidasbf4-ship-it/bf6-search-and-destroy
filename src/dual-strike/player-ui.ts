import { Logging } from 'bf6-portal-utils/logging/index.ts';
import { SolidUI } from 'bf6-portal-utils/solid-ui/index.ts';
import { UI }      from 'bf6-portal-utils/ui/index.ts';
import { UIContainer }  from 'bf6-portal-utils/ui/components/container/index.ts';
import { UIText }       from 'bf6-portal-utils/ui/components/text/index.ts';

import { DualStrike } from './index.ts';

export class PlayerUI {

    // ── Couleurs ─────────────────────────────────────────────

    private static readonly _FRIENDLY_BRIGHT      = mod.CreateVector(0.471, 0.949, 1.0);   // #78F2FF cyan
    private static readonly _FRIENDLY_BACKGROUND  = mod.CreateVector(0.188, 0.380, 0.400);
    private static readonly _FRIENDLY_DARK        = mod.CreateVector(0.416, 0.599, 0.657); // #6A99A8
    private static readonly _ENEMY_BRIGHT         = mod.CreateVector(0.996, 0.561, 0.443); // #FE8F71 orange
    private static readonly _ENEMY_BACKGROUND     = mod.CreateVector(0.398, 0.224, 0.177);
    private static readonly _ENEMY_DARK           = mod.CreateVector(0.749, 0.498, 0.431); // #BF7F6E
    private static readonly _CONTESTED_COLOR      = mod.CreateVector(1.0, 0.843, 0.0);     // #FFD700 gold
    private static readonly _NEUTRAL_DARK         = mod.CreateVector(0.3,  0.3,  0.3);

    // ── Registre statique ────────────────────────────────────

    private static readonly _PLAYERS = new Map<number, PlayerUI>();
    private static _logger: Logging;
    private static _gameState:   DualStrike.State;
    private static _gameOptions: DualStrike.Options;

    public static setLogger(logger: Logging): void { this._logger = logger; }

    public static setGameState(gameState: DualStrike.State): void {
        this._gameState = gameState;
    }

    public static setGameOptions(gameOptions: DualStrike.Options): void {
        this._gameOptions = gameOptions;
    }

    public static handlePlayerJoinGame(player: mod.Player): void {
        const playerId = mod.GetObjId(player);
        if (PlayerUI._logger.willLog(Logging.LogLevel.Debug)) {
            PlayerUI._logger.log(`<PUI> P-${playerId} rejoint`, Logging.LogLevel.Debug);
        }
        if (!mod.GetSoldierState(player, mod.SoldierStateBool.IsAISoldier)) {
            PlayerUI._PLAYERS.set(playerId, new PlayerUI(player));
        }
    }

    public static handlePlayerLeaveGame(playerId: number): void {
        PlayerUI._PLAYERS.get(playerId)?._destroy();
        PlayerUI._PLAYERS.delete(playerId);
    }

    public static delete(playerId: number): void {
        PlayerUI.handlePlayerLeaveGame(playerId);
    }

    public static deleteGameStartUIs(): void {
        for (const ui of PlayerUI._PLAYERS.values()) {
            for (const el of ui._gameStartElements) el.delete();
            ui._gameStartElements = [];
        }
    }

    // ── Instance ─────────────────────────────────────────────

    private readonly _player:   mod.Player;
    private readonly _playerId: number;

    private _gameStartElements:  UI.Element[] = [];
    private _roundInfoElements:  UI.Element[] = [];
    private _hudElements:        UI.Element[] = [];
    private _roundEndElements:   UI.Element[] = [];
    private _gameEndElements:    UI.Element[] = [];

    private constructor(player: mod.Player) {
        this._player   = player;
        this._playerId = mod.GetObjId(player);

        if (!PlayerUI._gameState.currentRoundId) {
            this._createGameStartUI();
        }

        this._createRoundInfoUI();
        this._createHUD();
        this._createRoundEndUI();
        this._createGameEndUI();

        if (PlayerUI._logger.willLog(Logging.LogLevel.Info)) {
            PlayerUI._logger.log(`<PUI> UI cree pour P-${this._playerId}`, Logging.LogLevel.Info);
        }
    }

    private _destroy(): void {
        const allElements = [
            ...this._gameStartElements,
            ...this._roundInfoElements,
            ...this._hudElements,
            ...this._roundEndElements,
            ...this._gameEndElements,
        ];
        for (const el of allElements) el.delete();
    }

    // ── Helpers ───────────────────────────────────────────────

    /** Retourne true si ce joueur est dans l'equipe dont le teamId correspond a l'unitName donne. */
    private _isOnUnit(unitName: string): boolean {
        return PlayerUI._gameState.playerMap[this._playerId] === unitName;
    }

    /** Couleur "amie/ennemie" selon l'equipe du joueur et l'equipe ciblee. */
    private _colorFor(unitName: string): () => mod.Vector3 {
        return () => this._isOnUnit(unitName)
            ? PlayerUI._FRIENDLY_BRIGHT
            : PlayerUI._ENEMY_BRIGHT;
    }

    private _bgFor(unitName: string): () => mod.Vector3 {
        return () => this._isOnUnit(unitName)
            ? PlayerUI._FRIENDLY_BACKGROUND
            : PlayerUI._ENEMY_BACKGROUND;
    }

    // ── Ecran de demarrage ────────────────────────────────────

    private _createGameStartUI(): void {
        const visible = SolidUI.createMemo(
            () => PlayerUI._gameState.gameStarted && !PlayerUI._gameState.currentRoundId
        );

        // Titre du mode
        const title = SolidUI.h(UIText, {
            x: 155, y: 130,
            width: 700, height: 40,
            anchor: mod.UIAnchor.TopLeft,
            message: () => mod.Message(mod.stringkeys.dualStrike.gameMode),
            textSize: 30,
            textAnchor: mod.UIAnchor.TopLeft,
            textColor: UI.COLORS.BF_GREY_1,
            bgFill: mod.UIBgFill.None,
            visible,
            receiver: this._player,
        });
        this._gameStartElements.push(title);

        // Affectation d'equipe
        const teamName = SolidUI.h(UIText, {
            x: 69, y: 650,
            width: 342, height: 70,
            anchor: mod.UIAnchor.BottomRight,
            message: () => {
                const name = PlayerUI._gameState.playerMap[this._playerId];
                return mod.Message(
                    name === 'Alpha'
                        ? mod.stringkeys.dualStrike.alphaSide
                        : mod.stringkeys.dualStrike.bravoSide,
                );
            },
            textSize: 30,
            textColor: UI.COLORS.WHITE,
            bgFill: mod.UIBgFill.None,
            visible,
            receiver: this._player,
        });
        this._gameStartElements.push(teamName);

        // Score cible
        const firstTo = SolidUI.h(UIText, {
            x: 69, y: 580,
            width: 342, height: 50,
            anchor: mod.UIAnchor.BottomRight,
            message: () => mod.Message(mod.stringkeys.dualStrike.firstTo, 6),
            textSize: 22,
            textColor: UI.COLORS.BF_GREY_2,
            bgFill: mod.UIBgFill.None,
            visible,
            receiver: this._player,
        });
        this._gameStartElements.push(firstTo);
    }

    // ── Ecran de debut de manche ──────────────────────────────

    private _createRoundInfoUI(): void {
        const visible = SolidUI.createMemo(
            () => PlayerUI._gameState.gameStarted
               && PlayerUI._gameState.currentRoundId > 0
               && !PlayerUI._gameState.roundStarted,
        );

        const container = SolidUI.h(UIContainer, {
            width: 1000, height: 500,
            bgFill: mod.UIBgFill.None,
            visible,
            receiver: this._player,
        });
        this._roundInfoElements.push(container);

        // Fond gauche
        new UIContainer({
            parent: container,
            width: 500, height: 260,
            anchor: mod.UIAnchor.TopLeft,
            bgColor: PlayerUI._FRIENDLY_DARK,
            bgAlpha: 0.85,
            bgFill: mod.UIBgFill.GradientRight,
        });
        // Fond droit
        new UIContainer({
            parent: container,
            width: 500, height: 260,
            anchor: mod.UIAnchor.TopRight,
            bgColor: PlayerUI._FRIENDLY_DARK,
            bgAlpha: 0.85,
            bgFill: mod.UIBgFill.GradientLeft,
        });

        // Numero de manche
        SolidUI.h(UIText, {
            parent: container,
            y: 20, width: 1000, height: 140,
            anchor: mod.UIAnchor.TopCenter,
            textSize: 130,
            textColor: PlayerUI._FRIENDLY_BRIGHT,
            bgFill: mod.UIBgFill.None,
            message: () => mod.Message(mod.stringkeys.dualStrike.round, PlayerUI._gameState.currentRoundId),
        });

        // Score actuel
        SolidUI.h(UIText, {
            parent: container,
            y: 170, width: 1000, height: 70,
            anchor: mod.UIAnchor.TopCenter,
            textSize: 60,
            textColor: UI.COLORS.WHITE,
            bgFill: mod.UIBgFill.None,
            message: () => mod.Message(
                mod.stringkeys.dualStrike.score,
                PlayerUI._gameState.scores['Alpha'],
                PlayerUI._gameState.scores['Bravo'],
            ),
        });

        // Description de l'objectif
        new UIContainer({
            parent: container,
            y: 280, width: 500, height: 80,
            anchor: mod.UIAnchor.TopLeft,
            bgColor: UI.COLORS.BF_GREY_3,
            bgAlpha: 0.85,
            bgFill: mod.UIBgFill.GradientRight,
        });
        new UIContainer({
            parent: container,
            y: 280, width: 500, height: 80,
            anchor: mod.UIAnchor.TopRight,
            bgColor: UI.COLORS.BF_GREY_3,
            bgAlpha: 0.85,
            bgFill: mod.UIBgFill.GradientLeft,
        });
        SolidUI.h(UIText, {
            parent: container,
            y: 280, width: 1000, height: 80,
            anchor: mod.UIAnchor.TopCenter,
            textSize: 22,
            textColor: UI.COLORS.WHITE,
            bgFill: mod.UIBgFill.None,
            message: () => mod.Message(mod.stringkeys.dualStrike.objective),
        });

        // Compte a rebours de deploiement
        const deployVisible = SolidUI.createMemo(
            () => visible() && PlayerUI._gameState.roundStarted && !PlayerUI._gameState.roundDeploymentReleased,
        );
        const deployCountdown = SolidUI.h(UIText, {
            x: 69, y: 550,
            width: 342, height: 100,
            anchor: mod.UIAnchor.BottomRight,
            message: () => mod.Message(
                mod.stringkeys.dualStrike.deployCountdown,
                deployVisible() ? PlayerUI._gameState.clock : 0,
            ),
            textSize: 28,
            textColor: UI.COLORS.WHITE,
            bgColor: UI.COLORS.WHITE,
            bgAlpha: 1,
            bgFill: mod.UIBgFill.OutlineThin,
            visible: deployVisible,
            receiver: this._player,
        });
        this._roundInfoElements.push(deployCountdown);
    }

    // ── HUD en jeu ────────────────────────────────────────────

    private _createHUD(): void {
        const visible = SolidUI.createMemo(
            () => PlayerUI._gameState.gameStarted && !PlayerUI._gameState.gameEnded,
        );

        // --- Scorebar superieure (tickets + zones) ---
        const hudContainer = SolidUI.h(UIContainer, {
            y: 80,
            width: 720, height: 130,
            anchor: mod.UIAnchor.TopCenter,
            bgFill: mod.UIBgFill.None,
            visible,
            receiver: this._player,
        });
        this._hudElements.push(hudContainer);

        // Bloc Alpha (gauche)
        this._createTeamBlock(hudContainer, 'Alpha', mod.UIAnchor.TopLeft);
        // Bloc Bravo (droite)
        this._createTeamBlock(hudContainer, 'Bravo',  mod.UIAnchor.TopRight);

        // Separateur central : score des manches
        const scoreContainer = new UIContainer({
            parent: hudContainer,
            width: 120, height: 130,
            anchor: mod.UIAnchor.TopCenter,
            bgColor: UI.COLORS.BF_GREY_4,
            bgAlpha: 0.88,
            bgFill: mod.UIBgFill.Solid,
        });

        SolidUI.h(UIText, {
            parent: scoreContainer,
            width: 120, height: 130,
            textSize: 64,
            textColor: UI.COLORS.WHITE,
            bgFill: mod.UIBgFill.None,
            message: () => mod.Message(
                mod.stringkeys.dualStrike.score,
                PlayerUI._gameState.scores['Alpha'],
                PlayerUI._gameState.scores['Bravo'],
            ),
        });

        // --- Barres de capture des zones A, B et C ---
        // Zone A (gauche) et B (droite) sur la premiere ligne
        const zonesTopContainer = SolidUI.h(UIContainer, {
            y: 220,
            width: 560, height: 70,
            anchor: mod.UIAnchor.TopCenter,
            bgFill: mod.UIBgFill.None,
            visible,
            receiver: this._player,
        });
        this._hudElements.push(zonesTopContainer);

        this._createZoneBar(zonesTopContainer, 'A', mod.UIAnchor.TopLeft);
        this._createZoneBar(zonesTopContainer, 'B', mod.UIAnchor.TopRight);

        // Zone C (centre) sur la deuxieme ligne
        const zonesBottomContainer = SolidUI.h(UIContainer, {
            y: 298,
            width: 560, height: 70,
            anchor: mod.UIAnchor.TopCenter,
            bgFill: mod.UIBgFill.None,
            visible,
            receiver: this._player,
        });
        this._hudElements.push(zonesBottomContainer);

        this._createZoneBar(zonesBottomContainer, 'C', mod.UIAnchor.TopCenter);
    }

    /** Bloc d'equipe : victoires de manche + tickets. */
    private _createTeamBlock(parent: UIContainer, unitName: string, anchor: mod.UIAnchor): void {
        const container = new UIContainer({
            parent,
            width: 280, height: 130,
            anchor,
            bgColor: this._bgFor(unitName),
            bgAlpha: 0.88,
            bgFill: mod.UIBgFill.Solid,
        });

        // Nom de l'equipe
        SolidUI.h(UIText, {
            parent: container,
            y: 6, width: 280, height: 36,
            textSize: 22,
            textColor: this._colorFor(unitName),
            bgFill: mod.UIBgFill.None,
            message: () => mod.Message(unitName === 'Alpha'
                ? mod.stringkeys.dualStrike.alphaSide
                : mod.stringkeys.dualStrike.bravoSide,
            ),
        });

        // Victoires de manche (etoiles / chiffre)
        SolidUI.h(UIText, {
            parent: container,
            y: 44, width: 280, height: 46,
            textSize: 40,
            textColor: this._colorFor(unitName),
            bgFill: mod.UIBgFill.None,
            message: () => mod.Message(PlayerUI._gameState.scores[unitName]),
        });

        // Tickets
        SolidUI.h(UIText, {
            parent: container,
            y: 94, width: 280, height: 30,
            textSize: 18,
            textColor: UI.COLORS.WHITE,
            bgFill: mod.UIBgFill.None,
            message: () => mod.Message(
                mod.stringkeys.dualStrike.tickets,
                PlayerUI._gameState.tickets[unitName],
            ),
        });
    }

    /** Barre de capture pour une zone (A, B ou C). */
    private _createZoneBar(parent: UIContainer, zone: 'A' | 'B' | 'C', anchor: mod.UIAnchor): void {
        const percent   = () => zone === 'A' ? PlayerUI._gameState.zoneAPercent
                              : zone === 'B' ? PlayerUI._gameState.zoneBPercent
                              :                PlayerUI._gameState.zoneCPercent;
        const owner     = () => zone === 'A' ? PlayerUI._gameState.zoneAOwner
                              : zone === 'B' ? PlayerUI._gameState.zoneBOwner
                              :                PlayerUI._gameState.zoneCOwner;
        const capturing = () => zone === 'A' ? PlayerUI._gameState.zoneACapturingTeam
                              : zone === 'B' ? PlayerUI._gameState.zoneBCapturingTeam
                              :                PlayerUI._gameState.zoneCCapturingTeam;
        const contested = () => zone === 'A' ? PlayerUI._gameState.zoneAContested
                              : zone === 'B' ? PlayerUI._gameState.zoneBContested
                              :                PlayerUI._gameState.zoneCContested;

        const zoneColor = (): mod.Vector3 => {
            if (contested()) return PlayerUI._CONTESTED_COLOR;
            const o = owner();
            if (o === 0) {
                const c = capturing();
                return c === 0 ? PlayerUI._NEUTRAL_DARK
                    : c === 1 ? PlayerUI._FRIENDLY_BRIGHT
                    : PlayerUI._ENEMY_BRIGHT;
            }
            return o === 1 ? PlayerUI._FRIENDLY_BRIGHT : PlayerUI._ENEMY_BRIGHT;
        };

        const container = new UIContainer({
            parent,
            width: 260, height: 70,
            anchor,
            bgColor: UI.COLORS.BF_GREY_4,
            bgAlpha: 0.85,
            bgFill: mod.UIBgFill.Solid,
        });

        // Lettre de la zone
        SolidUI.h(UIText, {
            parent: container,
            x: 8, y: 4, width: 30, height: 30,
            textSize: 26,
            textColor: zoneColor,
            bgFill: mod.UIBgFill.None,
            message: () => mod.Message(
                zone === 'A' ? mod.stringkeys.dualStrike.zoneA
              : zone === 'B' ? mod.stringkeys.dualStrike.zoneB
              :                mod.stringkeys.dualStrike.zoneC,
            ),
        });

        // Etat textuel (% ou "POSSEDE" ou "CONTESTE")
        SolidUI.h(UIText, {
            parent: container,
            y: 4, width: 260, height: 30,
            textSize: 20,
            textColor: zoneColor,
            bgFill: mod.UIBgFill.None,
            message: () => {
                if (contested()) return mod.Message(mod.stringkeys.dualStrike.contested);
                const o = owner();
                if (o !== 0) return mod.Message(mod.stringkeys.dualStrike.zoneOwned);
                const p = percent();
                if (p === 0) return mod.Message('');
                return mod.Message(mod.stringkeys.dualStrike.zoneCapturing, p);
            },
        });

        // Barre de progression
        const barBg = new UIContainer({
            parent: container,
            x: 8, y: 42,
            width: 244, height: 16,
            bgColor: UI.COLORS.BF_GREY_3,
            bgAlpha: 0.9,
            bgFill: mod.UIBgFill.Solid,
        });

        SolidUI.h(UIContainer, {
            parent: barBg,
            width: () => Math.round((percent() / 100) * 244),
            height: 16,
            anchor: mod.UIAnchor.TopLeft,
            bgColor: zoneColor,
            bgAlpha: 0.9,
            bgFill: mod.UIBgFill.Solid,
        });
    }

    // ── Ecran de fin de manche ────────────────────────────────

    private _createRoundEndUI(): void {
        const visible = SolidUI.createMemo(
            () => PlayerUI._gameState.roundEnded
               && !PlayerUI._gameState.gameEnded
               && !PlayerUI._gameState.resetting,
        );

        const isWinner = SolidUI.createMemo(() => {
            if (!visible()) return false;
            const unitName = PlayerUI._gameState.playerMap[this._playerId];
            return !!unitName && PlayerUI._gameState.winningUnitName === unitName;
        });

        const container = SolidUI.h(UIContainer, {
            width: 1920, height: 500,
            bgFill: mod.UIBgFill.None,
            visible,
            receiver: this._player,
        });
        this._roundEndElements.push(container);

        SolidUI.h(UIContainer, {
            parent: container,
            width: 960, height: 300,
            anchor: mod.UIAnchor.TopLeft,
            bgColor: () => isWinner() ? PlayerUI._FRIENDLY_DARK : PlayerUI._ENEMY_DARK,
            bgAlpha: 0.9,
            bgFill: mod.UIBgFill.GradientRight,
        });
        SolidUI.h(UIContainer, {
            parent: container,
            width: 960, height: 300,
            anchor: mod.UIAnchor.TopRight,
            bgColor: () => isWinner() ? PlayerUI._FRIENDLY_DARK : PlayerUI._ENEMY_DARK,
            bgAlpha: 0.9,
            bgFill: mod.UIBgFill.GradientLeft,
        });

        // "MANCHE GAGNEE / MANCHE PERDUE"
        SolidUI.h(UIText, {
            parent: container,
            width: 1920, height: 300,
            anchor: mod.UIAnchor.TopCenter,
            textSize: 200,
            textColor: () => isWinner() ? PlayerUI._FRIENDLY_BRIGHT : PlayerUI._ENEMY_BRIGHT,
            bgFill: mod.UIBgFill.None,
            message: () => mod.Message(
                isWinner()
                    ? mod.stringkeys.dualStrike.roundWon
                    : mod.stringkeys.dualStrike.roundLost,
            ),
        });

        // Raison de la victoire / defaite
        SolidUI.h(UIText, {
            parent: container,
            y: 310, width: 1920, height: 80,
            anchor: mod.UIAnchor.TopCenter,
            textSize: 36,
            textColor: () => isWinner() ? PlayerUI._FRIENDLY_BRIGHT : PlayerUI._ENEMY_BRIGHT,
            bgFill: mod.UIBgFill.None,
            message: () => {
                const cond = PlayerUI._gameState.winCondition ?? 'bothZonesCaptured';
                return mod.Message(
                    isWinner()
                        ? (mod.stringkeys.dualStrike.winReasons as Record<string, string>)[cond]
                        : (mod.stringkeys.dualStrike.loseReasons as Record<string, string>)[cond],
                );
            },
        });

        // Compte a rebours manche suivante
        const nextCountdownVisible = SolidUI.createMemo(
            () => visible() && !PlayerUI._gameState.gameEnded,
        );
        const nextCountdown = SolidUI.h(UIText, {
            width: 1920, height: 60,
            anchor: mod.UIAnchor.BottomCenter,
            textSize: 28,
            textColor: UI.COLORS.WHITE,
            bgColor: UI.COLORS.BF_GREY_4,
            bgAlpha: 0.8,
            bgFill: mod.UIBgFill.Blur,
            visible: nextCountdownVisible,
            message: () => mod.Message(
                mod.stringkeys.dualStrike.nextRoundCountdown,
                PlayerUI._gameState.currentRoundId + 1,
                nextCountdownVisible() ? PlayerUI._gameState.clock : 0,
            ),
            receiver: this._player,
        });
        this._roundEndElements.push(nextCountdown);
    }

    // ── Ecran de fin de match ─────────────────────────────────

    private _createGameEndUI(): void {
        const visible = SolidUI.createMemo(
            () => PlayerUI._gameState.gameEnded
               && PlayerUI._gameState.winningUnitName !== undefined,
        );

        const isWinner = SolidUI.createMemo(() => {
            if (!visible()) return false;
            const unitName = PlayerUI._gameState.playerMap[this._playerId];
            return !!unitName && PlayerUI._gameState.winningUnitName === unitName;
        });

        const container = SolidUI.h(UIContainer, {
            width: 1920, height: 500,
            bgFill: mod.UIBgFill.None,
            visible,
            receiver: this._player,
        });
        this._gameEndElements.push(container);

        SolidUI.h(UIContainer, {
            parent: container,
            width: 960, height: 300,
            anchor: mod.UIAnchor.TopLeft,
            bgColor: () => isWinner() ? PlayerUI._FRIENDLY_DARK : PlayerUI._ENEMY_DARK,
            bgAlpha: 0.9,
            bgFill: mod.UIBgFill.GradientRight,
        });
        SolidUI.h(UIContainer, {
            parent: container,
            width: 960, height: 300,
            anchor: mod.UIAnchor.TopRight,
            bgColor: () => isWinner() ? PlayerUI._FRIENDLY_DARK : PlayerUI._ENEMY_DARK,
            bgAlpha: 0.9,
            bgFill: mod.UIBgFill.GradientLeft,
        });

        // "VICTOIRE / DEFAITE"
        SolidUI.h(UIText, {
            parent: container,
            width: 1920, height: 300,
            anchor: mod.UIAnchor.TopCenter,
            textSize: 240,
            textColor: () => isWinner() ? PlayerUI._FRIENDLY_BRIGHT : PlayerUI._ENEMY_BRIGHT,
            bgFill: mod.UIBgFill.None,
            message: () => mod.Message(
                isWinner()
                    ? mod.stringkeys.dualStrike.victory
                    : mod.stringkeys.dualStrike.defeat,
            ),
        });

        // Score final
        SolidUI.h(UIText, {
            parent: container,
            y: 310, width: 1920, height: 80,
            anchor: mod.UIAnchor.TopCenter,
            textSize: 36,
            textColor: () => isWinner() ? PlayerUI._FRIENDLY_BRIGHT : PlayerUI._ENEMY_BRIGHT,
            bgFill: mod.UIBgFill.None,
            message: () => {
                if (!visible()) return mod.Message('');
                const wName  = PlayerUI._gameState.winningUnitName!;
                const lName  = wName === 'Alpha' ? 'Bravo' : 'Alpha';
                const wScore = PlayerUI._gameState.scores[wName];
                const lScore = PlayerUI._gameState.scores[lName];
                return mod.Message(
                    isWinner()
                        ? mod.stringkeys.dualStrike.victoryReason
                        : mod.stringkeys.dualStrike.defeatReason,
                    wScore, lScore,
                );
            },
        });

        // Compte a rebours de fin de partie
        const countdown = SolidUI.h(UIText, {
            width: 1920, height: 60,
            anchor: mod.UIAnchor.BottomCenter,
            textSize: 28,
            textColor: UI.COLORS.WHITE,
            bgColor: UI.COLORS.BF_GREY_4,
            bgAlpha: 0.8,
            bgFill: mod.UIBgFill.Blur,
            visible,
            message: () => mod.Message(
                mod.stringkeys.dualStrike.gameEndCountdown,
                visible() ? PlayerUI._gameState.clock : 0,
            ),
            receiver: this._player,
        });
        this._gameEndElements.push(countdown);
    }
}
