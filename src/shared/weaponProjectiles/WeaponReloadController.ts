/** Fire-rate gate for a weapon block; no `fireRate` = always loaded. */
export class WeaponReloadController {
	private nextReady = 0;

	/** True (and starts the cooldown) when ready; false while reloading. The rate is the chain's at this very shot */
	tryFire(fireRate: number | undefined): boolean {
		if (fireRate === undefined || fireRate <= 0) return true;
		if (time() < this.nextReady) return false;

		this.nextReady = time() + 1 / fireRate;
		return true;
	}
}
