import { ConfigControlList } from "client/gui/configControls/ConfigControlsList";
import type {
	ConfigControlListDefinition,
	ConfigControlTemplateList,
} from "client/gui/configControls/ConfigControlsList";

const list = (a: string[]) => {
	const n = a.map((v) => `- ${v}`);
	return n.join("\n");
};
export class PlayerSettingsCredits extends ConfigControlList {
	constructor(gui: ConfigControlListDefinition & ConfigControlTemplateList) {
		super(gui);

		this.addCategory("");
		this.addCategory("anywaymachines ( Original Developers )");
		{
			this.addLine(
				list([
					//
					"Maks_gaming ( 3QAXM )",
					"i3ym ( i3ymm )",
					"sam (samlovebutter)",
				]),
			);
		}
		this.addCategory("");
		this.addCategory("Temporary Interactive ( Maintainer )");
		{
			this.addLine("- FtRookie");
		}
		this.addCategory("");
		this.addCategory("Contributors");
		{
			this.addLine(
				list([
					//
					"ek587290135",
					"space-cee ( No_2name2 )",
					"Rey ( romati54 )",
					"Valkyrie ( EnterUsernameHere404 )",
					"bfg ( bfgtrigger )",
					"secretnoe",
					"Tony Stark ( 2Jonh2 )",
					"4t4t ( pooandmint )",
					"Nick ( NickZhYT )",
					"Reap ( ThatisSocrazi )",
				]),
			);
		}
		this.addCategory("");
		this.addCategory("Music");
		{
			this.addLine("- lookatel ( hiro_br123segundo )");
		}
		this.addCategory("");
		this.addCategory("Modellers");
		{
			this.addLine(
				list([
					//
					"Era ( Eravium )",
					"bq ( BQ_nk )",
					"Pork ( Touched_Pork )",
				]),
			);
		}
		this.addCategory("");
		this.addCategory("Translators");
		{
			this.addLine(
				list([
					//
					"PouPeuu [ Finnish ]",
					"jevilgamer13 [ Portuguese BR ]",
				]),
			);
		}
	}
}
