import { LoadingController } from "client/controller/LoadingController";
import { LogControl } from "client/gui/static/LogControl";
import { Action } from "engine/client/Action";
import { InputController } from "engine/client/InputController";
import { Keybinds } from "engine/client/Keybinds";
import { Component } from "engine/shared/component/Component";
import { ObservableCollectionArr } from "engine/shared/event/ObservableCollection";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { Signal } from "engine/shared/event/Signal";
import type { MainScreenLayout } from "client/gui/MainScreenLayout";

const undoKeybind = Keybinds.registerDefinition(
	"undo",
	["Undo"],
	[
		["LeftControl", "Z"],
		["RightControl", "Z"],
	],
);
const redoKeybind = Keybinds.registerDefinition(
	"redo",
	["Redo"],
	[
		["LeftControl", "Y"],
		["RightControl", "Y"],
		["LeftControl", "LeftShift", "Z"],
		["LeftControl", "RightShift", "Z"],
		["RightControl", "LeftShift", "Z"],
		["RightControl", "RightShift", "Z"],
	],
);

interface Operation {
	readonly description: string;
	readonly undo: () => void | Response;
	readonly redo: () => void | Response;
}

@injectable
export class ActionController extends Component {
	readonly undoAction = this.parent(new Action(() => this.undo()));
	readonly redoAction = this.parent(new Action(() => this.redo()));

	readonly onUndo = new Signal<(operation: Operation) => void>();
	readonly onRedo = new Signal<(operation: Operation) => void>();
	private readonly history = new ObservableCollectionArr<Operation>();
	private readonly redoHistory = new ObservableCollectionArr<Operation>();
	/** an operation waits on the server, and the next one would act on blocks it has not placed or removed yet */
	private readonly running = new ObservableValue(false);

	private readonly combineStack: { readonly description: string | undefined; readonly items: Operation[] }[] = [];

	constructor(@inject mainScreen: MainScreenLayout, @inject keybinds: Keybinds) {
		super();

		this.undoAction.subCanExecuteFrom({
			isntLoading: LoadingController.isNotLoading,
			notRunning: this.running.createBased((r) => !r),
			historyNotEmpty: this.history.createBased((ops) => ops.size() !== 0),
		});
		this.redoAction.subCanExecuteFrom({
			isntLoading: LoadingController.isNotLoading,
			notRunning: this.running.createBased((r) => !r),
			historyNotEmpty: this.redoHistory.createBased((ops) => ops.size() !== 0),
		});

		this.parent(mainScreen.registerTopRightButton("Undo")) //
			.subscribeToAction(this.undoAction)
			.subscribeVisibilityFrom({ main_enabled: this.enabledState });
		this.parent(mainScreen.registerTopRightButton("Redo")) //
			.subscribeToAction(this.redoAction)
			.subscribeVisibilityFrom({ main_enabled: this.enabledState });

		this.event.subscribeRegistration(() =>
			keybinds.fromDefinition(undoKeybind).onDown(() => {
				// Ctrl+Shift+Z holds Ctrl+Z too, and belongs to redo
				if (!InputController.isShiftPressed()) this.undoAction.execute();
				return "Pass";
			}),
		);
		this.event.subscribeRegistration(() =>
			keybinds.fromDefinition(redoKeybind).onDown(() => {
				this.redoAction.execute();
				return "Pass";
			}),
		);
	}

	execute<TResult extends Response>(description: string, undo: () => Response, func: () => TResult): TResult {
		const result = func();
		if (result.success) {
			this.appendOperation({ description, undo, redo: func });
		}

		return result;
	}

	appendRedo(operation: Operation): void {
		this.redoHistory.push(operation);
	}
	appendOperation(operation: Operation): void {
		const combineStack = this.combineStack[this.combineStack.size() - 1];
		if (combineStack) combineStack.items.push(operation);
		else this.history.push(operation);

		this.redoHistory.clear();
	}

	clearHistory(): void {
		this.history.clear();
		this.redoHistory.clear();
	}

	/** Runs `func`, recording the operations appended meanwhile as one undo step, closed even when `func` throws.
	 * Operations go to the newest open combine: one started while `func` yields takes the operations appended after it,
	 * `func`'s included, until it closes. Each removes its own entry rather than whichever is on top. */
	combine<T>(description: string | undefined, func: () => T): T {
		const stack = { description, items: [] as Operation[] };
		this.combineStack.push(stack);

		try {
			return func();
		} finally {
			const index = this.combineStack.indexOf(stack);
			if (index !== -1) this.combineStack.remove(index);
			this.appendCombined(stack);
		}
	}
	private appendCombined(stack: { readonly description: string | undefined; readonly items: Operation[] }): void {
		if (stack.items.isEmpty()) return;

		this.appendOperation({
			description: stack.description ?? stack.items.map((c) => c.description).join(" + "),
			undo: () => {
				for (let i = stack.items.size() - 1; i >= 0; i--) {
					const op = stack.items[i];

					const resp = op.undo();
					if (typeIs(resp, "table") && !resp.success) {
						return resp;
					}
				}
			},
			redo: () => {
				for (const op of stack.items) {
					const resp = op.redo();
					if (typeIs(resp, "table") && !resp.success) {
						return resp;
					}
				}
			},
		});
	}

	private refused: Operation | undefined;
	/** Moves the operation to the other history only once it ran, so a refused or failed one can be pressed again */
	private run(
		from: ObservableCollectionArr<Operation>,
		to: ObservableCollectionArr<Operation>,
		kind: "undo" | "redo",
	): void {
		const operation = from.pop();
		if (!operation) return;

		const fail = (message: string) =>
			LogControl.instance.addLine(
				`Error ${kind === "undo" ? "undoing" : "redoing"} "${operation.description}": ${message}`,
			);

		let done = false;
		let dropped = false;
		this.running.set(true);
		try {
			const response = operation[kind]();
			if (response && !response.success) {
				// a second refusal is one that stays, and it would keep the operations before it out of reach
				dropped = this.refused === operation;
				this.refused = operation;
				fail(dropped ? `${response.message}. Skipped` : response.message);
				return;
			}

			done = true;
		} catch (err) {
			// indexing a plot's Blocks folder by the uuid of a block deleted since the operation was recorded
			const [missing] = tostring(err).find("is not a valid member of", 1, true);
			if (missing === undefined) throw err;

			dropped = true;
			fail("a block in it no longer exists");
			return;
		} finally {
			this.running.set(false);
			if (!dropped) (done ? to : from).push(operation);
		}

		(kind === "undo" ? this.onUndo : this.onRedo).Fire(operation);
		LogControl.instance.addLine(`${kind === "undo" ? "Undone" : "Redone"} "${operation.description}"`);
	}

	private redo(): void {
		this.run(this.redoHistory, this.history, "redo");
	}

	private undo(): void {
		this.run(this.history, this.redoHistory, "undo");
	}
}
