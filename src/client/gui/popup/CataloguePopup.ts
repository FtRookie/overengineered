import { InsertService, MarketplaceService } from "@rbxts/services";
import { ImageTraitsReader } from "client/gui/popup/ImageTraits";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { TextBoxControl } from "engine/client/gui/TextBoxControl";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import { ArgsSignal } from "engine/shared/event/Signal";
import type { ImageColor, ImageTraits } from "client/gui/popup/ImageTraits";
import type { Theme, ThemeColorKey } from "client/Theme";

type FilterDefinition = GuiObject & { readonly Options: GuiObject };
type FiltersDefinition = GuiObject & {
	readonly Heading: GuiObject & { readonly Reset: GuiButton };
	readonly Content: GuiObject & {
		readonly Shape: FilterDefinition;
		readonly Background: FilterDefinition;
		readonly Color: FilterDefinition & { readonly Options: { readonly Swatches: GuiObject } };
		readonly Creator: GuiObject & { readonly TextBox: TextBox };
	};
};
type DetailDefinition = GuiObject & { readonly ValueLabel: TextLabel };
type PropertiesDefinition = GuiObject & {
	readonly Content: ScrollingFrame & {
		readonly Preview: ImageLabel;
		readonly Title: TextLabel;
		readonly Creator: TextLabel;
		readonly Description: TextLabel;
		readonly Details: GuiObject & {
			readonly Aspect: DetailDefinition;
			readonly ID: DetailDefinition;
			readonly Created: DetailDefinition;
			readonly Updated: DetailDefinition;
		};
	};
	readonly Use: GuiButton;
};
type ImageCardDefinition = GuiButton & {
	readonly Image: ImageLabel;
	readonly Title: TextLabel;
	readonly Creator: TextLabel;
};
type CataloguePopupDefinition = GuiObject & {
	readonly Filters: FiltersDefinition;
	readonly Images: GuiObject & {
		readonly Heading: GuiObject & { readonly CloseButton: GuiButton };
		readonly Content: GuiObject & {
			readonly Search: TextBox;
			readonly Results: GuiObject & {
				readonly Status: TextLabel;
				readonly List: ScrollingFrame & { readonly Template: ImageCardDefinition };
			};
		};
	};
	readonly Properties: PropertiesDefinition;
};

/** Creator Store decals, as GetFreeDecalsAsync lists them: numbers arrive as text */
type FoundDecal = { readonly AssetId: string | number; readonly Name: string; readonly CreatorName: string };
type DecalPage = { readonly Results: readonly FoundDecal[] };

const anyOption = "Any";
/** Wider or taller than this is no longer square */
const squareRatio = 1.1;
/** How much of an image has to be of a color to be found by it */
const colorShare = 0.3;

/** The store's search takes no more than text, so these go by what comes back */
class Filters extends Control<FiltersDefinition> {
	readonly changed = new ArgsSignal();
	private readonly shape = new ObservableValue<string>(anyOption);
	private readonly background = new ObservableValue<string>(anyOption);
	private readonly color = new ObservableValue<string>(anyOption);
	private readonly creator = new ObservableValue<string>("");

	constructor(gui: FiltersDefinition) {
		super(gui);

		const { Shape, Background, Color, Creator } = gui.Content;
		const swatches = Color.Options.Swatches.GetChildren();
		const options: (readonly [value: ObservableValue<string>, buttons: readonly Instance[]])[] = [
			[this.shape, Shape.Options.GetChildren()],
			[this.background, Background.Options.GetChildren()],
			[this.color, [...Color.Options.GetChildren(), ...swatches]],
		];
		this.$onInjectAuto((theme: Theme) => {
			for (const [value, buttons] of options) {
				for (const button of buttons) {
					if (!button.IsA("GuiButton")) continue;

					const name = button.Name;
					const control = this.parent(new Control(button)).addButtonAction(() => value.set(name));
					const outline = button.FindFirstChildOfClass("UIStroke");
					if (outline) {
						control.event.subscribeObservable(value, (v) => (outline.Enabled = v === name), true);
						continue;
					}
					control.themeButton(
						theme,
						value.createBased((v): ThemeColorKey => (v === name ? "buttonActive" : "backgroundSecondary")),
					);
				}
			}
		});

		const creatorBox = this.parent(new TextBoxControl(Creator.TextBox));
		this.event.subscribe(creatorBox.submitted, (text) => this.creator.set(text.trim().lower()));

		for (const value of [this.shape, this.background, this.color, this.creator]) {
			this.event.subscribeObservable(value, () => this.changed.Fire());
		}
		this.parent(new Control(gui.Heading.Reset)).addButtonAction(() => {
			creatorBox.text.set("");
			this.creator.set("");
			for (const [value] of options) value.set(anyOption);
		});
	}

	needTraits(): boolean {
		return [this.shape, this.background, this.color].any((value) => value.get() !== anyOption);
	}
	/** `traits` are undefined until read, which nothing that goes by them passes */
	pass({ CreatorName }: FoundDecal, traits: ImageTraits | undefined): boolean {
		if (CreatorName.lower().find(this.creator.get(), 1, true)[0] === undefined) return false;
		if (!this.needTraits()) return true;
		if (!traits) return false;

		const { ratio, transparent, colors } = traits;
		const shape = ratio > squareRatio ? "Wide" : ratio < 1 / squareRatio ? "Tall" : "Square";
		if (this.shape.get() !== anyOption && this.shape.get() !== shape) return false;

		const background = transparent ? "Transparent" : "Solid";
		if (this.background.get() !== anyOption && this.background.get() !== background) return false;

		const color = this.color.get();
		return color === anyOption || (colors.get(color as ImageColor) ?? 0) >= colorShare;
	}
}

class Properties extends Control<PropertiesDefinition> {
	readonly decal = new ObservableValue<FoundDecal | undefined>(undefined);

	constructor(gui: PropertiesDefinition, picked: (decalId: string) => void) {
		super(gui);

		this.event.subscribeObservable(this.decal, (decal) => this.showDecal(decal), true);
		this.parent(new Control(gui.Use)).addButtonAction(() => {
			const decal = this.decal.get();
			if (decal) picked(tostring(decal.AssetId));
		});
	}

	private showDecal(decal: FoundDecal | undefined) {
		this.gui.Visible = decal !== undefined;
		if (!decal) return;

		const { Preview, Title, Creator, Description, Details } = this.gui.Content;
		const id = tostring(decal.AssetId);
		this.gui.Content.CanvasPosition = Vector2.zero;
		Preview.Image = `rbxthumb://type=Asset&id=${id}&w=420&h=420`;
		Title.Text = decal.Name;
		Creator.Text = `by ${decal.CreatorName}`;
		Description.Visible = false;
		Details.ID.ValueLabel.Text = id;
		for (const row of [Details.Aspect, Details.Created, Details.Updated]) row.ValueLabel.Text = "-";

		const stale = () => this.isDestroyed() || this.decal.get() !== decal;
		task.spawn(() => {
			const traits = ImageTraitsReader.read(id);
			if (!traits || stale()) return;

			Details.Aspect.ValueLabel.Text = ImageTraitsReader.ratioText(traits.ratio);
		});
		task.spawn(() => {
			const [ok, result] = pcall(() =>
				MarketplaceService.GetProductInfoAsync(tonumber(id)!, Enum.InfoType.Asset),
			);
			if (!ok || stale()) return;

			const info = result as AssetProductInfo;
			const description = (info.Description ?? "").trim();
			Description.Visible = description !== "";
			Description.Text = description;
			// both like 2010-10-09T17:11:31.013Z
			Details.Created.ValueLabel.Text = info.Created.sub(1, 10);
			Details.Updated.ValueLabel.Text = info.Updated.sub(1, 10);
		});
	}
}

type Entry = {
	readonly decal: FoundDecal;
	readonly card: Control<ImageCardDefinition>;
	reading: boolean;
	traits?: ImageTraits;
};

/** How near the end of the list, in pixels, the next page is asked for */
const loadAhead = 300;
/** Pages looked through for a filter that lets little pass, until the player scrolls or changes something */
const maxPages = 8;
const readAtOnce = 6;

/** Searches the Creator Store for images. `picked` gets a decal's id, not its image's */
@injectable
export class CataloguePopup extends Control<CataloguePopupDefinition> {
	private readonly list;
	private readonly template;
	private readonly filters;
	private readonly properties;
	private theme?: Theme;

	private readonly entries: Entry[] = [];
	private readonly found = new Set<string>();
	private query = "";
	private page = 0;
	private pagesLeft = 0;
	private ended = true;
	private failed = false;
	private loading = false;
	private reading = 0;

	constructor(picked: (decalId: string) => void) {
		const gui = Interface.getInterface<{
			Popups: { Crossplatform: { Catalogue: CataloguePopupDefinition } };
		}>().Popups.Crossplatform.Catalogue.Clone();
		super(gui);

		this.$onInjectAuto((theme: Theme) => (this.theme = theme));
		this.parent(new Control(gui.Images.Heading.CloseButton).addButtonAction(() => this.hideThenDestroy()));

		const content = gui.Images.Content;
		this.list = content.Results.List;
		this.template = this.asTemplate(this.list.Template);
		this.filters = this.parent(new Filters(gui.Filters));
		this.properties = this.parent(
			new Properties(gui.Properties, (id) => {
				picked(id);
				this.hideThenDestroy();
			}),
		);

		const search = this.parent(new TextBoxControl(content.Search));
		this.event.subscribe(search.submitted, (text) => this.search(text.trim()));
		this.event.subscribe(this.filters.changed, () => {
			this.pagesLeft = maxPages;
			this.refresh();
		});
		this.event.subscribe(this.list.GetPropertyChangedSignal("CanvasPosition"), () => {
			this.pagesLeft = maxPages;
			this.loadMore();
		});

		this.refresh();
		this.event.focusOnGamepad(gui.Images.Heading.CloseButton);
	}

	private search(query: string) {
		if (query === "" || (query === this.query && !this.failed)) return;

		for (const { card } of this.entries) card.destroy();
		this.entries.clear();
		this.found.clear();
		this.properties.decal.set(undefined);
		this.list.CanvasPosition = Vector2.zero;

		this.query = query;
		this.page = 0;
		this.pagesLeft = maxPages;
		this.ended = false;
		this.failed = false;
		this.loadPage();
		this.refresh();
	}

	private loadPage() {
		if (this.loading || this.ended) return;

		this.loading = true;
		this.pagesLeft--;
		const { query, page } = this;
		task.spawn(() => {
			const [ok, result] = pcall(
				() => (InsertService.GetFreeDecalsAsync(query, page) as unknown as readonly DecalPage[])[0].Results,
			);
			this.loading = false;
			if (this.isDestroyed()) return;
			if (query !== this.query) return this.loadPage();

			if (!ok) {
				$warn(`Could not search images: ${result}`);
				this.ended = true;
				this.failed = true;
				return this.refresh();
			}

			const before = this.entries.size();
			for (const decal of result) this.addImage(decal);
			this.page++;
			this.ended = this.entries.size() === before;
			this.refresh();
		});
	}
	private addImage(decal: FoundDecal) {
		// pages overlap when the store changes between them
		const id = tostring(decal.AssetId);
		if (this.found.has(id)) return;
		this.found.add(id);

		const gui = this.template();
		gui.LayoutOrder = this.entries.size();
		gui.Title.Text = decal.Name;
		gui.Creator.Text = `by ${decal.CreatorName}`;
		gui.Image.Image = `rbxthumb://type=Asset&id=${id}&w=150&h=150`;
		gui.Parent = this.list;

		const { decal: shown } = this.properties;
		const card = this.parent(new Control(gui)).addButtonAction(() => shown.set(decal));
		if (this.theme) {
			card.themeButton(
				this.theme,
				card.event.addObservable(
					shown.fReadonlyCreateBased((s): ThemeColorKey =>
						s === decal ? "buttonActive" : "backgroundSecondary",
					),
				),
			);
		}
		this.entries.push({ decal, card, reading: false });
	}

	private readTraits() {
		if (!this.filters.needTraits()) return;

		for (const entry of this.entries) {
			if (this.reading >= readAtOnce) return;
			if (entry.reading) continue;

			entry.reading = true;
			this.reading++;
			task.spawn(() => {
				entry.traits = ImageTraitsReader.read(tostring(entry.decal.AssetId));
				this.reading--;
				if (!this.isDestroyed()) this.refresh();
			});
		}
	}
	private refresh() {
		this.readTraits();

		let visible = 0;
		for (const { decal, card, traits } of this.entries) {
			const pass = this.filters.pass(decal, traits);
			card.instance.Visible = pass;
			if (pass) visible++;
		}

		const status = this.gui.Images.Content.Results.Status;
		status.Visible = visible === 0;
		if (this.query === "") status.Text = "SEARCH FOR AN IMAGE";
		else if (this.failed) status.Text = "SEARCH FAILED, TRY AGAIN";
		else if (this.loading || this.reading > 0 || (!this.ended && this.pagesLeft > 0)) status.Text = "SEARCHING..";
		else status.Text = "NO RESULTS";

		// the list has its new length only then
		task.defer(() => this.loadMore());
	}
	private loadMore() {
		if (this.isDestroyed() || this.reading > 0 || this.pagesLeft <= 0) return;

		const bottom = this.list.AbsoluteCanvasSize.Y - this.list.AbsoluteWindowSize.Y;
		if (this.list.CanvasPosition.Y >= bottom - loadAhead) this.loadPage();
	}
}
