import { InsertService } from "@rbxts/services";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { TextBoxControl } from "engine/client/gui/TextBoxControl";

type ImageCardDefinition = GuiButton & {
	readonly Image: ImageLabel;
	readonly Title: TextLabel;
	readonly Creator: TextLabel;
};
type CataloguePopupDefinition = GuiObject & {
	readonly Images: GuiObject & {
		readonly Heading: GuiObject & {
			readonly CloseButton: GuiButton;
			readonly Search: TextBox;
		};
		readonly List: ScrollingFrame & {
			readonly Template: ImageCardDefinition;
		};
		readonly Status: TextLabel;
	};
};

/** Creator Store decals, as GetFreeDecalsAsync lists them: numbers arrive as text */
type FoundDecal = { readonly AssetId: string | number; readonly Name: string; readonly CreatorName: string };
type DecalPage = { readonly Results: readonly FoundDecal[] };

/** How near the end of the list, in pixels, the next page is asked for */
const loadAhead = 300;

/** Searches the Creator Store for images. `picked` gets a decal's id, not its image's */
export class CataloguePopup extends Control<CataloguePopupDefinition> {
	constructor(picked: (decalId: string) => void) {
		const gui = Interface.getInterface<{
			Popups: { Crossplatform: { Catalogue: CataloguePopupDefinition } };
		}>().Popups.Crossplatform.Catalogue.Clone();
		super(gui);

		const { Heading: heading, List: list, Status: status } = gui.Images;
		this.parent(new Control(heading.CloseButton).addButtonAction(() => this.hideThenDestroy()));
		const search = this.parent(new TextBoxControl(heading.Search));
		const template = this.asTemplate(list.Template);

		const setStatus = (text: string | undefined) => {
			status.Visible = text !== undefined;
			status.Text = text ?? "";
		};
		setStatus("SEARCH FOR AN IMAGE");

		const cards: Control[] = [];
		const shown = new Set<string>();
		const addCard = ({ AssetId, Name, CreatorName }: FoundDecal) => {
			const id = tostring(AssetId);
			// pages overlap when the store changes between them
			if (shown.has(id)) return;
			shown.add(id);

			const card = template();
			card.LayoutOrder = cards.size();
			card.Title.Text = Name;
			card.Creator.Text = `by ${CreatorName}`;
			card.Image.Image = `rbxthumb://type=Asset&id=${id}&w=150&h=150`;
			card.Parent = list;
			cards.push(
				this.parent(new Control(card)).addButtonAction(() => {
					picked(id);
					this.hideThenDestroy();
				}),
			);
		};

		let query = "";
		let page = 0;
		let ended = true;
		let loading = false;
		const loadPage = () => {
			if (loading || ended) return;

			loading = true;
			const asked = query;
			task.spawn(() => {
				const [ok, result] = pcall(
					() => (InsertService.GetFreeDecalsAsync(asked, page) as unknown as readonly DecalPage[])[0].Results,
				);
				loading = false;
				if (this.isDestroyed()) return;
				if (asked !== query) return loadPage();

				if (!ok) {
					$warn(`Could not search images: ${result}`);
					ended = true;
					// for the same search to be entered again
					query = "";
					if (cards.isEmpty()) setStatus("SEARCH FAILED, TRY AGAIN");
					return;
				}

				const before = cards.size();
				for (const decal of result) addCard(decal);
				page++;
				ended = cards.size() === before;
				setStatus(cards.isEmpty() ? "NO IMAGES FOUND" : undefined);
			});
		};

		this.event.subscribe(search.submitted, (text) => {
			const entered = text.trim();
			if (entered === "" || entered === query) return;

			for (const card of cards) card.destroy();
			cards.clear();
			shown.clear();
			list.CanvasPosition = Vector2.zero;
			setStatus("SEARCHING..");

			query = entered;
			page = 0;
			ended = false;
			loadPage();
		});
		this.event.subscribe(list.GetPropertyChangedSignal("CanvasPosition"), () => {
			const bottom = list.AbsoluteCanvasSize.Y - list.AbsoluteWindowSize.Y;
			if (list.CanvasPosition.Y >= bottom - loadAhead) loadPage();
		});

		this.event.focusOnGamepad(heading.CloseButton);
	}
}
