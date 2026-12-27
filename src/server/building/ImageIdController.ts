import { AssetService, MarketplaceService, Players } from "@rbxts/services";
import { HostedService } from "engine/shared/di/HostedService";
import { t } from "engine/shared/t";
import { CustomRemotes } from "shared/Remotes";
import { AssetUtils } from "shared/utils/AssetUtils";

const LOOKUPS_PER_WINDOW = 20;
const LOOKUP_WINDOW = 60;

/** Answers `imageId`: a decal's page shows the decal's id, while a texture only loads from its image's id */
@injectable
export class ImageIdController extends HostedService {
	/** Only answers that were found, so a failed request is retried next time */
	private readonly images = new Map<number, number>();
	private readonly lookups = new Map<number, { readonly since: number; count: number }>();

	constructor() {
		super();

		this.event.subscribeRegistration(() =>
			CustomRemotes.imageId.subscribe((player, id) => this.request(player, id)),
		);
		this.event.subscribe(Players.PlayerRemoving, (player) => this.lookups.delete(player.UserId));
	}

	private request(player: Player, id: unknown): Response<{ readonly id: number }> {
		if (!t.typeCheck(id, AssetUtils.tId)) return { success: false, message: "That is not an image ID" };

		const known = this.images.get(id);
		if (known !== undefined) return { success: true, id: known };

		if (!this.allowLookup(player)) {
			return { success: false, message: "Too many image IDs at once. Try again in a minute" };
		}
		return this.find(id);
	}

	private allowLookup(player: Player): boolean {
		const now = os.clock();
		let entry = this.lookups.get(player.UserId);
		if (!entry || now - entry.since > LOOKUP_WINDOW) {
			entry = { since: now, count: 0 };
			this.lookups.set(player.UserId, entry);
		}

		entry.count++;
		return entry.count <= LOOKUPS_PER_WINDOW;
	}

	private find(id: number): Response<{ readonly id: number }> {
		const [found, info] = pcall(() => MarketplaceService.GetProductInfoAsync(id, Enum.InfoType.Asset));
		if (!found) return { success: false, message: `Could not find an image with the ID ${id}` };

		const assetType = (info as AssetProductInfo).AssetTypeId;
		if (assetType === AssetTypeId.Image) {
			this.images.set(id, id);
			return { success: true, id };
		}
		if (assetType !== AssetTypeId.Decal) return { success: false, message: `${id} is not an image` };

		const [loaded, model] = pcall(() => AssetService.LoadAssetAsync(id));
		if (!loaded) $warn(`Could not load decal ${id}: ${model}`);

		const texture = loaded ? model?.FindFirstChildWhichIsA("Decal", true)?.Texture : undefined;
		if (loaded) model?.Destroy();

		const image = texture !== undefined ? (AssetUtils.idOf(texture) ?? AssetUtils.idInLink(texture)) : undefined;
		if (image === undefined) {
			return { success: false, message: `Could not get the image of decal ${id}. Enter its image ID instead` };
		}

		this.images.set(id, image);
		return { success: true, id: image };
	}
}
