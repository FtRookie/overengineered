export abstract class ProtectedClass {
	constructor(caller: LuaSourceContainer, callback: () => void) {
		caller.GetPropertyChangedSignal("Parent").Connect(callback);
	}
}
