import { CatalogueCreations, creationsReady } from "client/gui/popup/CatalogueCreations";
import { CatalogueImages } from "client/gui/popup/CatalogueImages";
import { OptionFilter } from "client/gui/popup/CatalogueOptions";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import type { CatalogueCreationsDefinition } from "client/gui/popup/CatalogueCreations";
import type { CatalogueImagesDefinition } from "client/gui/popup/CatalogueImages";

type HeadingDefinition = GuiObject & { readonly Tabs: GuiObject; readonly CloseButton: GuiButton };
type CataloguePopupDefinition = GuiObject & {
	readonly ImagesPage: CatalogueImagesDefinition & { readonly Images: { readonly Heading: HeadingDefinition } };
	readonly CreationsPage: CatalogueCreationsDefinition & {
		readonly Creations: { readonly Heading: HeadingDefinition };
	};
};

type CatalogueTab = "Images" | "Creations";

/** Opens at `tab`. `picked` gets the id of the image to use; without it images are only shown */
export class CataloguePopup extends Control<CataloguePopupDefinition> {
	constructor(tab: CatalogueTab, picked?: (decalId: string) => void) {
		const gui = Interface.getInterface<{
			Popups: { Crossplatform: { Catalogue: CataloguePopupDefinition } };
		}>().Popups.Crossplatform.Catalogue.Clone();
		super(gui);

		const { ImagesPage, CreationsPage } = gui;
		const use = picked
			? (id: string) => {
					picked(id);
					this.hideThenDestroy();
				}
			: undefined;
		this.parent(new CatalogueImages(ImagesPage, use));
		if (creationsReady) this.parent(new CatalogueCreations(CreationsPage, () => this.hideThenDestroy()));

		const show = (name: string) => {
			ImagesPage.Visible = name === "Images";
			CreationsPage.Visible = name === "Creations";
		};
		for (const { Tabs, CloseButton } of [ImagesPage.Images.Heading, CreationsPage.Creations.Heading]) {
			this.parent(new Control(CloseButton)).addButtonAction(() => this.hideThenDestroy());

			Tabs.Visible = creationsReady;
			const own: CatalogueTab = Tabs.IsDescendantOf(ImagesPage) ? "Images" : "Creations";
			const tabs = this.parent(new OptionFilter(Tabs, own));
			this.event.subscribeObservable(tabs.value, (name) => {
				if (name === own) return;

				show(name);
				// the other page has tabs of its own, and these are right again once this page is back
				tabs.reset();
			});
		}
		show(tab);

		this.event.focusOnGamepad((tab === "Images" ? ImagesPage.Images : CreationsPage.Creations).Heading.CloseButton);
	}
}
