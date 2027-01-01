import { Players, RunService } from "@rbxts/services";
import { AlertPopup } from "client/gui/popup/AlertPopup";
import { OptionFilter, ToggleFilter } from "client/gui/popup/CatalogueOptions";
import { Control } from "engine/client/gui/Control";
import { TextBoxControl } from "engine/client/gui/TextBoxControl";
import { ComponentChildren } from "engine/shared/component/ComponentChildren";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { Strings } from "engine/shared/fixes/String.propmacro";
import { CustomRemotes } from "shared/Remotes";
import { Serializer } from "shared/Serializer";
import type { SaveImportController } from "client/controller/SaveImportController";
import type { PopupController } from "client/gui/PopupController";
import type { Theme, ThemeColorKey } from "client/Theme";
import type { CatalogueBuild, CatalogueGenre, CatalogueSearch } from "shared/Remotes";

type FilterDefinition = GuiObject & { readonly Options: GuiObject };
type DetailDefinition = GuiObject & { readonly ValueLabel: TextLabel };
type BuildCardDefinition = GuiButton & {
	readonly Icon: ImageLabel;
	readonly Title: TextLabel;
	readonly Creator: TextLabel;
	readonly Blocks: TextLabel;
};
export type CatalogueCreationsDefinition = GuiObject & {
	readonly Filters: GuiObject & {
		readonly Heading: GuiObject & { readonly Reset: GuiButton };
		readonly Content: GuiObject & {
			readonly Sort: FilterDefinition;
			readonly Blocks: FilterDefinition;
			readonly Creator: FilterDefinition & { readonly TextBox: TextBox };
			readonly Genres: FilterDefinition;
		};
	};
	readonly Creations: GuiObject & {
		readonly Content: GuiObject & {
			readonly Search: TextBox;
			readonly Results: GuiObject & {
				readonly Status: TextLabel;
				readonly List: ScrollingFrame & { readonly Template: BuildCardDefinition };
			};
		};
	};
	readonly Properties: PropertiesDefinition;
};
type PropertiesDefinition = GuiObject & {
	readonly Content: ScrollingFrame & {
		readonly Preview: GuiObject & { readonly Icon: ImageLabel };
		readonly Title: TextLabel;
		readonly Creator: TextLabel;
		readonly Description: TextLabel;
		readonly Genres: TextLabel;
		readonly Details: GuiObject & {
			readonly Blocks: DetailDefinition;
			readonly FileSize: DetailDefinition;
			readonly Loads: DetailDefinition;
			readonly Published: DetailDefinition;
			readonly Number: DetailDefinition;
		};
	};
	readonly Load: GuiButton;
	readonly Report: GuiButton;
	readonly Delete: GuiButton;
};

// fixme: only made-up builds so far, until the backend stores published ones
export const creationsReady = RunService.IsStudio();

const blockRanges: { readonly [k in string]: { readonly minBlocks?: number; readonly maxBlocks?: number } } = {
	Small: { maxBlocks: 499 },
	Medium: { minBlocks: 500, maxBlocks: 2000 },
	Large: { minBlocks: 2001 },
};
/** How near the end of the list, in pixels, the next page is asked for */
const loadAhead = 300;

const colorOf = (build: CatalogueBuild) => Serializer.Color3Serializer.deserialize(build.color);

@injectable
class Properties extends Control<PropertiesDefinition> {
	readonly build = new ObservableValue<CatalogueBuild | undefined>(undefined);

	constructor(gui: PropertiesDefinition, loaded: () => void) {
		super(gui);

		this.event.subscribeObservable(this.build, (build) => this.showBuild(build), true);
		this.$onInjectAuto((imports: SaveImportController, popups: PopupController) => {
			this.parent(new Control(gui.Load)).addButtonAction(() => {
				const build = this.build.get();
				if (!build) return;

				imports.importSlot(build.number).then((response) => {
					if (response?.success) loaded();
				});
			});
			for (const button of [gui.Report, gui.Delete]) {
				this.parent(new Control(button)).addButtonAction(() =>
					popups.showPopup(new AlertPopup("This does not work yet")),
				);
			}
		});
	}

	private showBuild(build: CatalogueBuild | undefined) {
		this.gui.Visible = build !== undefined;
		if (!build) return;

		const { Preview, Title, Creator, Description, Details, Genres } = this.gui.Content;
		this.gui.Content.CanvasPosition = Vector2.zero;
		Preview.Icon.ImageColor3 = colorOf(build);
		Title.Text = build.name;
		Creator.Text = `by ${build.author.name}`;
		Genres.Text = build.genres.join(", ");
		Genres.Visible = !build.genres.isEmpty();
		Description.Text = build.description;
		Description.Visible = build.description !== "";
		Details.Blocks.ValueLabel.Text = Strings.commaSeparated(build.blocks);
		Details.FileSize.ValueLabel.Text = `${Strings.commaSeparated(math.ceil(build.size / 1024))} KB`;
		Details.Loads.ValueLabel.Text = Strings.commaSeparated(build.loads);
		Details.Published.ValueLabel.Text = DateTime.fromUnixTimestamp(build.publishedAt).FormatUniversalTime(
			"YYYY-MM-DD",
			"en-us",
		);
		Details.Number.ValueLabel.Text = `${build.number.sub(1, 4)} ${build.number.sub(5)}`;

		const mine = build.author.id === Players.LocalPlayer.UserId;
		this.gui.Report.Visible = !mine;
		this.gui.Delete.Visible = mine;
	}
}

/** Browses the builds players have published. `loaded` runs once one is on the plot */
@injectable
export class CatalogueCreations extends Control<CatalogueCreationsDefinition> {
	private readonly list;
	private readonly template;
	private readonly properties;
	private readonly cards;
	private theme?: Theme;

	private readonly search = new ObservableValue<Omit<CatalogueSearch, "page">>({ query: "", sort: "Newest" });
	private page = 0;
	private ended = false;
	private loading = false;

	constructor(gui: CatalogueCreationsDefinition, loaded: () => void) {
		super(gui);

		const content = gui.Creations.Content;
		this.list = content.Results.List;
		this.template = this.asTemplate(this.list.Template);
		this.properties = this.parent(new Properties(gui.Properties, loaded));
		this.cards = this.parent(new ComponentChildren<Control>().withParentInstance(this.list));

		const { Sort, Blocks, Creator, Genres } = gui.Filters.Content;
		const sort = this.parent(new OptionFilter(Sort.Options, "Newest"));
		const owner = this.parent(new OptionFilter(Creator.Options, "Any"));
		const blocks = this.parent(new OptionFilter(Blocks.Options, "Any"));
		const genres = this.parent(new ToggleFilter(Genres.Options));
		const query = this.parent(new TextBoxControl(content.Search));
		const creator = this.parent(new TextBoxControl(Creator.TextBox));

		const update = () => {
			this.search.set({
				query: query.text.get().trim(),
				sort: sort.value.get() as CatalogueSearch["sort"],
				mine: owner.value.get() === "Mine" || undefined,
				creator: Strings.nonEmpty(creator.text.get().trim()),
				genres: genres.value.get() as readonly CatalogueGenre[],
				...(blockRanges[blocks.value.get()] ?? {}),
			});
			this.restart();
		};
		for (const { value } of [sort, blocks]) this.event.subscribeObservable(value, update);
		// one's own builds or those of a name, never both
		this.event.subscribeObservable(owner.value, (value) => {
			if (value === "Mine") creator.text.set("");
			update();
		});
		this.event.subscribeObservable(genres.value, update);
		this.event.subscribe(query.submitted, update);
		this.event.subscribe(creator.submitted, (name) => {
			if (name.trim() !== "") owner.reset();
			update();
		});
		this.parent(new Control(gui.Filters.Heading.Reset)).addButtonAction(() => {
			creator.text.set("");
			for (const option of [sort, owner, blocks]) option.reset();
			genres.reset();
			update();
		});
		this.event.subscribe(this.list.GetPropertyChangedSignal("CanvasPosition"), () => this.loadMore());

		this.$onInjectAuto((theme: Theme) => {
			this.theme = theme;
			this.restart();
		});
	}

	private restart() {
		this.cards.clear();
		this.properties.build.set(undefined);
		this.list.CanvasPosition = Vector2.zero;
		this.page = 0;
		this.ended = false;
		this.setStatus("LOADING..");
		this.loadPage();
	}
	private setStatus(text: string | undefined) {
		const status = this.gui.Creations.Content.Results.Status;
		status.Visible = text !== undefined;
		status.Text = text ?? "";
	}

	private loadPage() {
		if (this.loading || this.ended) return;

		this.loading = true;
		const search = this.search.get();
		const page = this.page;
		task.spawn(() => {
			let response: Response<{ readonly builds: readonly CatalogueBuild[]; readonly more: boolean }>;
			try {
				response = CustomRemotes.catalogue.search.send({ ...search, page });
			} finally {
				this.loading = false;
			}
			if (this.isDestroyed()) return;
			if (search !== this.search.get()) return this.loadPage();

			if (!response.success) {
				this.ended = true;
				if (this.cards.getAll().isEmpty()) this.setStatus(response.message.upper());
				return;
			}

			for (const build of response.builds) this.addBuild(build);
			this.page++;
			this.ended = !response.more;
			this.setStatus(this.cards.getAll().isEmpty() ? "NO RESULTS" : undefined);
			// the list has its new length only then
			task.defer(() => this.loadMore());
		});
	}
	private loadMore() {
		if (this.isDestroyed()) return;

		const bottom = this.list.AbsoluteCanvasSize.Y - this.list.AbsoluteWindowSize.Y;
		if (this.list.CanvasPosition.Y >= bottom - loadAhead) this.loadPage();
	}
	private addBuild(build: CatalogueBuild) {
		const gui = this.template();
		gui.LayoutOrder = this.cards.getAll().size() + 1; // 0 would be replaced on add
		gui.Icon.ImageColor3 = colorOf(build);
		gui.Title.Text = build.name;
		gui.Creator.Text = `by ${build.author.name}`;
		gui.Blocks.Text = `${Strings.commaSeparated(build.blocks)} blocks`;
		gui.Parent = this.list;

		const { build: shown } = this.properties;
		const card = this.cards.add(new Control(gui)).addButtonAction(() => shown.set(build));
		if (this.theme) {
			card.themeButton(
				this.theme,
				card.event.addObservable(
					shown.fReadonlyCreateBased((s): ThemeColorKey =>
						s === build ? "buttonActive" : "backgroundSecondary",
					),
				),
			);
		}
	}
}
