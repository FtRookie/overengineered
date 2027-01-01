import { GuiAnimator } from "client/gui/GuiAnimator";
import { updateLogs } from "client/UpdateLogs";
import { ButtonControl } from "engine/client/gui/Button";
import { Control } from "engine/client/gui/Control";
import { Interface } from "engine/client/gui/Interface";
import { PartialControl } from "engine/client/gui/PartialControl";
import { Strings } from "engine/shared/fixes/String.propmacro";

type LogDefinition = GuiObject & {
	readonly Content: GuiObject & {
		readonly Top: GuiObject & {
			readonly Date: GuiObject & {
				readonly PrettyDateText: TextLabel;
				readonly DateText: TextLabel;
			};
			readonly IconImage: ImageLabel;
		};
		readonly Details: TextLabel;
	};
};
type HaloLogDefinition = LogDefinition & {
	readonly Halo: UIShadow;
	readonly HaloEdge: UIStroke;
};
/** A template per UpdateLogEffect, named after it */
type ListDefinition = GuiObject & {
	readonly LogTemplate: LogDefinition;
	readonly Halo: HaloLogDefinition;
	readonly HotStuff: LogDefinition;
	readonly ptp: LogDefinition;
};

// engine-side tweens, repeating and reversing until the popup is destroyed with them; each fades from the template's
// own transparency, so the strength stays where it is authored
const pulse = new TweenInfo(1.4, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut, -1, true);
const fadeBy = 0.3;
const startPulse = (gui: HaloLogDefinition) => {
	GuiAnimator.tween(gui.Halo, { Transparency: math.min(1, gui.Halo.Transparency + fadeBy) }, pulse);
	GuiAnimator.tween(gui.HaloEdge, { Transparency: math.min(1, gui.HaloEdge.Transparency + fadeBy) }, pulse);
};

const template = Interface.getInterface<{
	Popups: { Crossplatform: { UpdateLogs: GuiObject } };
}>().Popups.Crossplatform.UpdateLogs;
template.Visible = false;

type UpdateLogsPopupParts = {
	readonly CloseButton: TextButton;
	readonly LogList: ListDefinition;
	readonly TitleLabel: TextLabel;
};

export class UpdateLogsPopup extends PartialControl<UpdateLogsPopupParts> {
	constructor() {
		super(template.Clone());

		this.onEnable(() => {
			this.parent(new ButtonControl(this.parts.CloseButton, () => this.destroy()));
			this.event.focusOnGamepad(this.parts.CloseButton);

			const logTemplate = this.asTemplate(this.parts.LogList.LogTemplate);
			const haloTemplate = this.asTemplate(this.parts.LogList.Halo);
			const hotStuffTemplate = this.asTemplate(this.parts.LogList.HotStuff);
			const ptpTemplate = this.asTemplate(this.parts.LogList.ptp);
			const templates = this.parent(new Control(this.parts.LogList));

			for (const log of updateLogs) {
				let gui: LogDefinition;
				if (log.Effect === "Halo") {
					const halo = haloTemplate();
					startPulse(halo);
					gui = halo;
				} else if (log.Effect === "HotStuff") {
					gui = hotStuffTemplate();
				} else if (log.Effect === "ptp") {
					gui = ptpTemplate();
				} else {
					gui = logTemplate();
				}
				templates.add(new Control(gui));

				gui.Content.Top.Date.DateText.Text = `${log.Header}\t${log.Date.split("T")[0]}`;
				gui.Content.Top.Date.PrettyDateText.Text = Strings.prettySecondsAgo(
					DateTime.now().UnixTimestamp - DateTime.fromIsoDate(log.Date)!.UnixTimestamp,
				);
				if (log.Icon) gui.Content.Top.IconImage.Image = `rbxassetid://${log.Icon}`;

				const newLine = this.asTemplate(gui.Content.Details);
				const content = this.parent(new Control(gui.Content));
				for (const line of log.Content) {
					const nextLine = newLine();
					content.add(new Control(nextLine));
					nextLine.Text = line;
				}
			}
		});
	}
}
