import { PerspectiveService } from "shared/PerspectiveService";

/** Class for working with local networking signals */
export namespace Signals {
	export namespace CAMERA {
		export const MOVED = PerspectiveService.camera()!.GetPropertyChangedSignal("CFrame");
	}
}
