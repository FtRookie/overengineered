import { ClientTelemetry } from "client/ClientTelemetry";
import { BlockPhotos } from "client/gui/help/BlockPhotos";
import { HelpArticle } from "client/gui/help/HelpArticle";
import {
	HelpBuilding,
	HelpBuildingTool,
	HelpConfiguringTool,
	HelpDeletingTool,
	HelpEditingTool,
	HelpGettingStarted,
	HelpGroupTool,
	HelpPaintingTool,
	HelpRules,
	HelpShapeTool,
	HelpTips,
	HelpAboutGame,
	HelpWeldingTool,
	HelpWiring,
} from "client/gui/help/HelpGuides";
import { Ponder } from "client/ponders/Ponder";
import { CarTutorial } from "client/tutorial2/tutorials/CarTutorial";
import { PlaneTutorial } from "client/tutorial2/tutorials/PlaneTutorial";
import { AnimationWrapperComponent } from "engine/client/gui/AnimationWrapperComponent";
import { ButtonControl } from "engine/client/gui/Button";
import { ButtonAnimatedClickComponent } from "engine/client/gui/ButtonAnimatedClickComponent";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { Keybinds } from "engine/client/Keybinds";
import { Component } from "engine/shared/component/Component";
import { ComponentChild } from "engine/shared/component/ComponentChild";
import { ComponentChildren } from "engine/shared/component/ComponentChildren";
import { Transforms } from "engine/shared/component/Transforms";
import { ObservableValue } from "engine/shared/event/ObservableValue";
import type { HelpArticleDefinition } from "client/gui/help/HelpArticle";
import type { PopupController } from "client/gui/PopupController";
import type { Theme } from "client/Theme";
import type { TutorialService } from "client/tutorial2/TutorialService";
import type { BlockHelpPage } from "shared/blocks/Block";

export type HelpArticleCtor = new (gui: HelpArticleDefinition) => HelpArticle;

type SectionButton = TextButton & {
	readonly TextLabel: TextLabel;
};
export type HelpIndexDefinition = ScrollingFrame & {
	readonly ChapterTemplate: TextLabel;
	readonly SectionTemplate: SectionButton;
};
/** The help sidebar: chapter headings, each followed by its sections, in the order they are added. */
export class HelpIndex extends Control<HelpIndexDefinition> {
	private readonly chapterTemplate;
	private readonly sectionTemplate;
	private readonly items: GuiObject[] = [];

	constructor(gui: HelpIndexDefinition) {
		super(gui);
		this.chapterTemplate = this.asTemplate(gui.ChapterTemplate);
		this.sectionTemplate = this.asTemplate(gui.SectionTemplate);
	}

	addChapter(name: string) {
		const heading = this.parent(new Control(this.chapterTemplate()));
		heading.instance.Text = name.upper();
		this.place(heading.instance);
		return heading;
	}
	addSection(name: string, action: () => void) {
		const button = this.parent(new Control(this.sectionTemplate()));
		button.instance.TextLabel.Text = name;
		button.addButtonAction(action);
		button.getComponent(ButtonAnimatedClickComponent);
		this.place(HelpIndex.itemOf(button));
		return button;
	}
	/** The click animation moves a section button into this wrapper on enable, so the list lays out the wrapper */
	static itemOf(section: Control): GuiObject {
		return section.getComponent(AnimationWrapperComponent).wrapper;
	}

	/** Lists only `shown` (from {@link itemOf}), in that order and without chapter headings; `undefined` lists all */
	filter(shown: readonly GuiObject[] | undefined) {
		this.gui.CanvasPosition = Vector2.zero;
		for (let i = 0; i < this.items.size(); i++) {
			this.items[i].Visible = shown === undefined;
			this.items[i].LayoutOrder = i + 1;
		}
		if (!shown) return;

		for (let i = 0; i < shown.size(); i++) {
			shown[i].Visible = true;
			shown[i].LayoutOrder = i + 1;
		}
	}

	private place<T extends GuiObject>(item: T): T {
		this.items.push(item);
		item.LayoutOrder = this.items.size();
		return item;
	}
}

export type HelpPageDefinition = GuiObject & {
	readonly Article: HelpArticleDefinition;
};
export type HelpFooterDefinition = GuiObject & {
	readonly PreviousButton: GuiButton;
	readonly NextButton: TextButton;
	readonly Pages: GuiObject & {
		readonly DotTemplate: GuiButton;
	};
};

const nextText = "NEXT →";
const dotSize = new UDim2(0, 13, 0, 13);
const activeDotSize = new UDim2(0, 35, 0, 13);

/**
 * The reading side of a help popup: the article area and its footer. Each section is an article class built into a
 * fresh clone of the article template when opened. Back and Next step through every page in section order, crossing
 * into the neighbouring section at either end; the dots pick a page within the current article.
 */
export class HelpPages extends Component {
	readonly section = new ObservableValue(-1);
	private readonly sections: HelpArticleCtor[] = [];
	private article?: HelpArticle;
	private page = 0;
	private readonly pageChanged = new ObservableValue(0);
	private finish?: { readonly text: string; readonly action: () => void };
	private readonly newArticle: () => HelpArticleDefinition;
	private texts?: readonly string[];

	constructor(page: HelpPageDefinition, footer: HelpFooterDefinition) {
		super();

		this.parent(new ButtonControl(footer.PreviousButton, () => this.turn(-1)));
		this.parent(
			new ButtonControl(footer.NextButton, () => {
				if (this.finish && this.atEnd()) this.finish.action();
				else this.turn(1);
			}),
		);

		const articleTemplate = page.Article;
		for (const child of [
			articleTemplate.HeaderTemplate,
			articleTemplate.BodyTemplate,
			articleTemplate.ImageTemplate,
			articleTemplate.FlowTemplate,
			articleTemplate.ButtonTemplate,
			articleTemplate.CodeTemplate,
		]) {
			child.Visible = false;
		}
		const newArticle = this.asTemplate(articleTemplate);
		this.newArticle = newArticle;
		const content = this.parent(new ComponentChild<HelpArticle>(true)).withParentInstance(page);

		const newDot = this.asTemplate(footer.Pages.DotTemplate);
		const dots = this.parent(new ComponentChildren<ButtonControl>().withParentInstance(footer.Pages));
		let dotButtons: GuiButton[] = [];

		this.event.subscribeObservable(this.section, (sectionIndex) => {
			const clazz = this.sections[sectionIndex];
			if (!clazz) return;

			this.article = content.set(new clazz(newArticle()));
			dots.clear();
			dotButtons = [];
			const pageCount = this.article.pageCount();
			for (let i = 0; i < pageCount; i++) {
				const dot = newDot();
				dot.LayoutOrder = i + 1;
				dots.add(new ButtonControl(dot, () => this.open(this.section.get(), i)));
				dotButtons.push(dot);
			}
			footer.Pages.Visible = pageCount > 1;
		});

		this.event.subscribeObservable(this.pageChanged, () => {
			const article = this.article;
			if (!article) return;

			article.showPage(this.page);
			footer.PreviousButton.Visible = this.section.get() > 0 || this.page > 0;
			const finish = this.atEnd() ? this.finish : undefined;
			footer.NextButton.Visible = finish !== undefined || !this.atEnd();
			footer.NextButton.Text = finish?.text ?? nextText;

			for (let i = 0; i < dotButtons.size(); i++) {
				const active = i === this.page;
				dotButtons[i].BackgroundTransparency = active ? 0 : 0.65;
				Transforms.create()
					.resize(dotButtons[i], active ? activeDotSize : dotSize, Transforms.quadOut02)
					.run(dotButtons[i], true);
			}
		});
	}

	/** Adds a section after the others and returns its index */
	addSection(clazz: HelpArticleCtor): number {
		this.sections.push(clazz);
		return this.sections.size() - 1;
	}
	sectionCount() {
		return this.sections.size();
	}
	/** Each section's {@link HelpArticle.searchText}, by section index; every article is built once, on the first call */
	searchTexts(): readonly string[] {
		this.texts ??= this.sections.map((clazz) => {
			const article = new clazz(this.newArticle());
			const text = article.searchText();
			article.destroy();
			return text;
		});
		return this.texts;
	}
	/** Keeps Next on the last page, labelled `text`, running `action` instead of stopping there */
	setFinish(text: string, action: () => void) {
		this.finish = { text, action };
	}

	open(sectionIndex: number, page: number) {
		this.section.set(sectionIndex);
		this.page = page;
		this.pageChanged.set(this.pageChanged.get() + 1);
	}
	turn(by: number) {
		const article = this.article;
		if (!article) return;

		const page = this.page + by;
		if (page >= 0 && page < article.pageCount()) {
			this.open(this.section.get(), page);
			return;
		}

		const sectionIndex = this.section.get() + by;
		if (sectionIndex < 0 || sectionIndex >= this.sections.size()) return;

		this.section.set(sectionIndex);
		this.open(sectionIndex, by > 0 ? 0 : (this.article?.pageCount() ?? 1) - 1);
	}

	private atEnd() {
		return this.section.get() === this.sections.size() - 1 && this.page === (this.article?.pageCount() ?? 1) - 1;
	}
}

const template = Interface.getInterface<{
	Popups: { Crossplatform: { Help: HelpPopupDefinition } };
}>().Popups.Crossplatform.Help;
template.Visible = false;

export type HelpPopupDefinition = GuiObject & {
	readonly Heading: GuiObject & {
		readonly TitleLabel: TextLabel;
		readonly SearchTextBox: TextBox;
		readonly CloseButton: GuiButton;
	};
	readonly Content: GuiObject & {
		readonly Sidebar: GuiObject & {
			readonly Sections: HelpIndexDefinition;
		};
		readonly Page: HelpPageDefinition;
	};
	readonly Footer: HelpFooterDefinition;
};
/** Every help article, grouped into chapters in the sidebar, laid out like the settings popup */
export class HelpPopup extends Control<HelpPopupDefinition> {
	constructor() {
		const gui = template.Clone();
		super(gui);

		this.$onInjectAuto(
			(
				theme: Theme,
				blockList: BlockList,
				keybinds: Keybinds,
				di: DIContainer,
				popupController: PopupController,
			) => {
				const pages = this.parent(new HelpPages(gui.Content.Page, gui.Footer));
				const index = this.parent(new HelpIndex(gui.Content.Sidebar.Sections));

				const sectionButtons: GuiObject[] = [];
				const listed: { readonly name: string; readonly item: GuiObject }[] = [];
				const addSection = (name: string, clazz: HelpArticleCtor) => {
					const at = pages.addSection(clazz);
					const button = index.addSection(name, () => pages.open(at, 0));
					listed.push({ name: name.lower(), item: HelpIndex.itemOf(button) });
					sectionButtons.push(button.instance);
				};

				index.addChapter("Basics");
				{
					addSection("Getting started", HelpGettingStarted);
					addSection("Building", HelpBuilding);
					addSection("Tips", HelpTips);
					addSection("Rules", HelpRules);
					addSection("About the game", HelpAboutGame);
				}
				index.addChapter("Tools");
				{
					addSection("Building tool", HelpBuildingTool);
					addSection("Editing tool", HelpEditingTool);
					addSection("Deleting tool", HelpDeletingTool);
					addSection("Configuring tool", HelpConfiguringTool);
					addSection("Wiring tool", HelpWiring);
					addSection("Welding tool", HelpWeldingTool);
					addSection("Painting tool", HelpPaintingTool);
					addSection("Shape tool", HelpShapeTool);
					addSection("Group tool", HelpGroupTool);
				}

				const tutorials = di.tryResolve<TutorialService>();
				if (tutorials && !tutorials.allTutorials.isEmpty()) {
					index.addChapter("Tutorials");
					for (const tutorial of tutorials.allTutorials) {
						if (tutorial === CarTutorial || tutorial === PlaneTutorial) continue; // fixme: not ready yet

						const start = () => {
							this.destroy();
							task.spawn(() => tutorials.run(tutorial));
						};
						addSection(
							tutorial.description,
							class extends HelpArticle {
								constructor(gui: HelpArticleDefinition) {
									super(gui);
									this.addPage(tutorial.description);
									if (tutorial.photo) {
										this.addImage(tutorial.photo.image, undefined, {
											aspect: tutorial.photo.aspect,
											capped: true,
										});
									}
									if (tutorial.about !== undefined) this.addBody(tutorial.about);
									this.addBody("Starting a tutorial clears your plot. Save your build first.");
									this.addButton("Start", start);
								}
							},
						);
					}
				}

				const withPages = blockList.sorted
					.filter((b) => b.page !== undefined && !b.hidden)
					.sort((left, right) => left.displayName.lower() < right.displayName.lower());

				// blocks sharing a page are listed once, under the page's family name
				const sections: { name: string; page: BlockHelpPage; members: (typeof withPages)[number][] }[] = [];
				const byPage = new Map<BlockHelpPage, (typeof sections)[number]>();
				for (const block of withPages) {
					const page = block.page!;
					const section = byPage.get(page);
					if (section) {
						section.members.push(block);
						continue;
					}

					const created = { name: page.family ?? block.displayName, page, members: [block] };
					byPage.set(page, created);
					sections.push(created);
				}
				sections.sort((left, right) => left.name.lower() < right.name.lower());

				if (!sections.isEmpty()) {
					index.addChapter("Blocks");
					const first = pages.sectionCount();
					const last = first + sections.size() - 1;
					const sectionOf = new Map<string, { readonly name: string; readonly at: number }>();
					for (let i = 0; i < sections.size(); i++) {
						const { name, members } = sections[i];
						for (const member of members) sectionOf.set(member.id, { name, at: first + i });
					}
					index.addSection("Discover", () => {
						let at = math.random(first, last);
						// skips the page already open, so each press moves somewhere new
						if (at === pages.section.get() && last > first) at = at === last ? first : at + 1;
						pages.open(at, 0);
					});
					const openLink = (at: number) => {
						pages.open(at, 0);
						// the pressed link went with the article it was in
						this.event.refocusGamepad();
					};
					for (const { name, page: blockPage, members } of sections) {
						addSection(
							name,
							class extends HelpArticle {
								constructor(gui: HelpArticleDefinition) {
									super(gui);
									blockPage.write(this);

									const links = (blockPage.related ?? []).mapFiltered((id) => sectionOf.get(id));
									if (!links.isEmpty()) {
										this.addHeader("See also");
										for (const link of links) this.addButton(link.name, () => openLink(link.at));
									}

									// a block that also has a ponder links to it from the end of its page
									for (const member of members) {
										if (!member.ponder) continue;

										this.addButton(`View Ponder: ${member.displayName}`, () => {
											ClientTelemetry.featureUsed("ponder");
											Ponder.open(member, blockList, popupController);
										});
									}
								}

								override addPage(title: string) {
									const page = this.pageCount() + 1;
									super.addPage(page === 1 ? `About ${name}` : title);

									let photo: ReturnType<typeof BlockPhotos.get>;
									for (const member of members) {
										photo = BlockPhotos.get(member.id, page);
										if (photo) break;
									}
									if (!photo) return;

									this.addImage(photo.image, undefined, {
										aspect: BlockPhotos.aspect,
										capped: true,
										rect: { offset: photo.offset, size: photo.size },
									});
								}
							},
						);
					}
				}

				const activeColor = theme.get("buttonActive");
				const idleColor = theme.get("backgroundSecondary");
				this.event.subscribeObservable(pages.section, (sectionIndex) => {
					for (let i = 0; i < sectionButtons.size(); i++) {
						sectionButtons[i].BackgroundColor3 = i === sectionIndex ? activeColor.get() : idleColor.get();
					}
				});

				const search = gui.Heading.SearchTextBox;
				// the block menu's search shortcut; -1 runs before its own subscription, which focuses the block search
				const searchKeybind = Keybinds.definitions.get("build_block_search");
				if (searchKeybind) {
					this.event.subscribeRegistration(() =>
						keybinds.fromDefinition(searchKeybind).onDown(() => {
							search.CaptureFocus();
							return "Sink";
						}, -1),
					);
				}
				this.event.subscribe(search.GetPropertyChangedSignal("Text"), () => {
					const query = search.Text.trim().fullLower();
					if (query === "") {
						index.filter(undefined);
						return;
					}

					const texts = pages.searchTexts();
					const byTitle = listed.filter(({ name }) => name.find(query, 1, true)[0] !== undefined);
					const byText = listed.filter(
						({ name }, i) =>
							name.find(query, 1, true)[0] === undefined &&
							texts[i].find(query, 1, true)[0] !== undefined,
					);
					index.filter([...byTitle, ...byText].map(({ item }) => item));
				});

				this.parent(new ButtonControl(gui.Heading.CloseButton, () => this.destroy()));
				this.event.focusOnGamepad(gui.Heading.CloseButton);
				pages.open(0, 0);
			},
		);
	}
}
