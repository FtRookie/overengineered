import { BlockLimits } from "shared/blocks/BlockLimits";
import { BlockListBuilder } from "shared/blocks/BlockListBuilder";
import { AblatorBlock } from "shared/blocks/blocks/AblatorBlock";
import { AESARadar } from "shared/blocks/blocks/AESARadar";
import { AltimeterBlock } from "shared/blocks/blocks/AltimeterBlock";
import { AngleOfAttackSensorBlock } from "shared/blocks/blocks/AngleOfAttackSensorBlock";
import { AngleSensorBlock } from "shared/blocks/blocks/AngleSensorBlock";
import { AttractorBlock } from "shared/blocks/blocks/AttractorBlock";
import { BackMountBlock } from "shared/blocks/blocks/BackMountBlock";
import { BallastBlock } from "shared/blocks/blocks/BallastBlock";
import { BeaconBlock } from "shared/blocks/blocks/BeaconBlock";
import { BearingShaftBlock } from "shared/blocks/blocks/BearingShaftBlock";
import { BracedShaftBlock } from "shared/blocks/blocks/BracedShaftBlock";
import { BreakDetectorBlock } from "shared/blocks/blocks/BreakDetectorBlock";
import { CameraBlock } from "shared/blocks/blocks/CameraBlock";
import { ChatSensorBlock } from "shared/blocks/blocks/ChatSensorBlock";
import { ClockTimeSensorBlock } from "shared/blocks/blocks/ClockTimeSensorBlock";
import { ControllerBlock } from "shared/blocks/blocks/ControllerBlock";
import { ControllerSensorBlock } from "shared/blocks/blocks/ControllerSensorBlock";
import { ControlSurfaceBlock } from "shared/blocks/blocks/ControlSurfaceBlock";
import { CooldownBlock } from "shared/blocks/blocks/CooldownBlock";
import { CounterBlock } from "shared/blocks/blocks/CounterBlock";
import { CouplingBlock } from "shared/blocks/blocks/CouplingBlock";
import { CustomDisplayBlock } from "shared/blocks/blocks/CustomDisplayBlock";
import { DelayBlock } from "shared/blocks/blocks/DelayBlock";
import { DevMeshBlock } from "shared/blocks/blocks/DevMeshBlock";
import { DevShapeBlock } from "shared/blocks/blocks/DevShapeBlock";
import { DisconnectBlock } from "shared/blocks/blocks/DisconnectBlock";
import { DozerBladeBlock } from "shared/blocks/blocks/DozerBladeBlock";
import { DynamometerBlock } from "shared/blocks/blocks/DynamometerBlock";
import { ExtinguisherBombBlock } from "shared/blocks/blocks/ExtinguisherBombBlock";
import { FallbackBlock } from "shared/blocks/blocks/FallbackBlock";
import { FireSensorBlock } from "shared/blocks/blocks/FireSensorBlock";
import { FlareBlock } from "shared/blocks/blocks/FlareBlock";
import { FlexTubeBlock } from "shared/blocks/blocks/FlexTubeBlock";
import { FlightControllerBlock } from "shared/blocks/blocks/FlightControllerBlocks";
import { FunctionBlock } from "shared/blocks/blocks/FunctionBlock";
import { GaugeBlock } from "shared/blocks/blocks/GaugeBlock";
import { GPSSensorBlock } from "shared/blocks/blocks/GPSSensorBlock";
import { GraviEngineBlocks } from "shared/blocks/blocks/GraviEngineBlocks";
import { GravitySensorBlock } from "shared/blocks/blocks/GravitySensorBlock";
import { BasicLogicGateBlocks } from "shared/blocks/blocks/grouped/BasicLogicGateBlocks";
import { BasicOperationBlocks } from "shared/blocks/blocks/grouped/BasicOperationBlocks";
import { BuildingBlocks } from "shared/blocks/blocks/grouped/BuildingBlocks";
import { ButtonBlocks } from "shared/blocks/blocks/grouped/ButtonBlocks";
import { GearboxBlocks } from "shared/blocks/blocks/grouped/GearboxBlocks";
import { GuiBlocks } from "shared/blocks/blocks/grouped/GuiBlocks";
import { HingeBlocks } from "shared/blocks/blocks/grouped/HingeBlocks";
import { LampBlocks } from "shared/blocks/blocks/grouped/LampBlocks";
import { LedDisplayBlocks } from "shared/blocks/blocks/grouped/LedDisplayBlocks";
import { LinearSliderBlocks } from "shared/blocks/blocks/grouped/LinearSliders";
import { MechanicalBlocks } from "shared/blocks/blocks/grouped/MechanicalBlocks";
import { PassengerSeatBlocks } from "shared/blocks/blocks/grouped/PassengerSeatBlocks";
import { PropellantBlocks } from "shared/blocks/blocks/grouped/PropellantBlocks";
import { ProximityBlocks } from "shared/blocks/blocks/grouped/ProximityBlocks";
import { RandomAccessMemoryBlocks } from "shared/blocks/blocks/grouped/RandomAccessMemoryBlocks";
import { RopeBlocks } from "shared/blocks/blocks/grouped/RopeBlocks";
import { ServoMotorBlocks } from "shared/blocks/blocks/grouped/ServoMotorBlocks";
import { StringOperationBlocks } from "shared/blocks/blocks/grouped/StringOperationBlocks";
import { TNTBlocks } from "shared/blocks/blocks/grouped/TNTBlocks";
import { TurnTables } from "shared/blocks/blocks/grouped/TurnTables";
import { WheelBlocks } from "shared/blocks/blocks/grouped/WheelBlocks";
import { WingBlocks } from "shared/blocks/blocks/grouped/WingsBlocks";
import { GuiStatBlock } from "shared/blocks/blocks/gui/GuiStatBlock";
import { GyroscopeBlock } from "shared/blocks/blocks/GyroscopeBlock";
import { HandleBlock } from "shared/blocks/blocks/HandleBlock";
import { HeliumBlock } from "shared/blocks/blocks/HeliumBlock";
import { HitchBlock } from "shared/blocks/blocks/HitchBlock";
import { IgniterBlock } from "shared/blocks/blocks/IgniterBlock";
import { ILSReceiverBlock } from "shared/blocks/blocks/ILSReceiverBlock";
import { ImpulseExtenderBlock } from "shared/blocks/blocks/ImpulseExtenderBlock";
import { ImpulseGeneratorBlock } from "shared/blocks/blocks/ImpulseGeneratorBlock";
import { IRSpotlightBlock } from "shared/blocks/blocks/IRSpotlightBlock";
import { JetEngineBlocks } from "shared/blocks/blocks/JetEngineBlocks";
import { JoystickSensorBlock } from "shared/blocks/blocks/JoystickSensorBlock";
import { KeyboardBlock } from "shared/blocks/blocks/KeyboardBlock";
import { KeySensorBlock } from "shared/blocks/blocks/KeySensorBlock";
import { LaserBlock } from "shared/blocks/blocks/LaserBlock";
import { LaserWarningSensorBlock } from "shared/blocks/blocks/LaserWarningSensorBlock";
import { LinearEasingBlock } from "shared/blocks/blocks/LinearEasingBlock";
import { LogicMemoryBlock } from "shared/blocks/blocks/LogicMemoryBlock";
import { LogicMemoryLegacyBlock } from "shared/blocks/blocks/LogicMemoryOldBlock";
import { LogicOverclockBlock } from "shared/blocks/blocks/LogicOverclockBlock";
import { LuaCircuitBlock } from "shared/blocks/blocks/LuaCircuitBlock";
import { MagnetBlock } from "shared/blocks/blocks/MagnetBlock";
import { MassSensorBlock } from "shared/blocks/blocks/MassSensorBlock";
import { MotorBlock } from "shared/blocks/blocks/MotorBlock";
import { MouseSensorBlock } from "shared/blocks/blocks/MouseSensorBlock";
import { NonVolatileMemoryBlock } from "shared/blocks/blocks/NonVolatileMemoryBlock";
import { NormalizedToAbsoluteBlock } from "shared/blocks/blocks/NormalizedToAbsoluteBlock";
import { NumericalFilterBlock } from "shared/blocks/blocks/NumericalFilterBlock";
import { OwnerCameraLocatorBlock } from "shared/blocks/blocks/OwnerCameraLocatorBlock";
import { OwnerLocatorBlock } from "shared/blocks/blocks/OwnerLocatorBlock";
import { ParachuteBlock } from "shared/blocks/blocks/ParachuteBlock";
import { ParagliderBlock } from "shared/blocks/blocks/ParagliderBlock";
import { ParticleBlocks } from "shared/blocks/blocks/particle/ParticleBlocks";
import { PhoneGyroSensorBlock } from "shared/blocks/blocks/PhoneGyroSensorBlock";
import { PhosphorBlock } from "shared/blocks/blocks/PhosphorBlock";
import { PhotocellBlock } from "shared/blocks/blocks/PhotocellBlock";
import { PIDControllerBlock } from "shared/blocks/blocks/PIDControllerBlock";
import { PingSensor } from "shared/blocks/blocks/PingSensor";
import { PistonBlock } from "shared/blocks/blocks/PistonBlock";
import { PlayerDetectorBlock } from "shared/blocks/blocks/PlayerDetectorBlock";
import { PointToScreenSpaceBlock } from "shared/blocks/blocks/PointToScreenSpaceBlock";
import { PropellerBlock } from "shared/blocks/blocks/PropellerBlock";
import { PwmBlock } from "shared/blocks/blocks/PwmBlock";
import { QueueMemoryBlock } from "shared/blocks/blocks/QueueMemoryBlock";
import { RadarBlocks } from "shared/blocks/blocks/RadarSectionBlock";
import { RadarWarningReceiver } from "shared/blocks/blocks/RadarWarningReceiver";
import { RadioReceiverBlock } from "shared/blocks/blocks/RadioReceiverBlock";
import { RadioTransmitterBlock } from "shared/blocks/blocks/RadioTransmitterBlock";
import { RandomBlock } from "shared/blocks/blocks/RandomBlock";
import { RCSEngineBlock } from "shared/blocks/blocks/RCSEngineBlock";
import { ReadonlyMemoryBlock, ReadonlyMemoryBlock16 } from "shared/blocks/blocks/ReadonlyMemoryBlocks";
import { RelativeVectorBlock } from "shared/blocks/blocks/RelativeVectorBlock";
import { RepeaterBlock } from "shared/blocks/blocks/RepeaterBlock";
import { RocketBlocks } from "shared/blocks/blocks/RocketEngineBlocks";
import { ScreenBlock } from "shared/blocks/blocks/ScreenBlock";
import { SelfVectorToTarget } from "shared/blocks/blocks/SelfVectorToTargetBlock";
import { SevenSegmentDisplayBlock } from "shared/blocks/blocks/SevenSegmentDisplayBlock";
import { SingleImpulseBlock } from "shared/blocks/blocks/SingleImpulseBlock";
import { SizeBlock } from "shared/blocks/blocks/SizeBlock";
import { SolidRocketMotorBlock } from "shared/blocks/blocks/SolidRocketMotorBlock";
import { SortedQueueBlock } from "shared/blocks/blocks/SortedQueueBlock";
import { SoundEffectBlockCreator } from "shared/blocks/blocks/sound/SoundEffectBlockCreator";
import { SoundFromIdBlock } from "shared/blocks/blocks/sound/SoundFromIdBlock";
import { SoundLengthBlock } from "shared/blocks/blocks/sound/SoundLengthBlock";
import { SpeakerBlock } from "shared/blocks/blocks/sound/SpeakerBlock";
import { SpawnBlock } from "shared/blocks/blocks/SpawnBlock";
import { SpeedometerBlock } from "shared/blocks/blocks/SpeedometerBlock";
import { SplineLerpBlock } from "shared/blocks/blocks/SplineLerpBlock";
import { StackMemoryBlock } from "shared/blocks/blocks/StackMemoryBlock";
import { SuspensionBlock } from "shared/blocks/blocks/SuspensionBlock";
import { SynthesizerBlock } from "shared/blocks/blocks/SynthesizerBlock";
import { TTSBlock } from "shared/blocks/blocks/TextToSpeechBlock";
import { TextureBlock } from "shared/blocks/blocks/TextureBlock";
import { ThermalCameraBlock } from "shared/blocks/blocks/ThermalCameraBlock";
import { ThermalSeekerBlock } from "shared/blocks/blocks/ThermalSeekerBlock";
import { TintBlock } from "shared/blocks/blocks/TintBlock";
import { TouchscreenBlock } from "shared/blocks/blocks/TouchscreenBlock";
import { TpsCounterBlock } from "shared/blocks/blocks/TpsCounterBlock";
import { TracerBlock } from "shared/blocks/blocks/TracerBlock";
import { ValueDeltaBlock } from "shared/blocks/blocks/ValueDeltaBlock";
import { ValueExtenderBlock } from "shared/blocks/blocks/ValueExtenderBlock";
import { VehicleSeatBlock } from "shared/blocks/blocks/VehicleSeatBlock";
import { CannonBarrels } from "shared/blocks/blocks/Weaponry/Cannon/CannonBarrels";
import { CannonBases } from "shared/blocks/blocks/Weaponry/Cannon/CannonBases";
import { CannonBreech } from "shared/blocks/blocks/Weaponry/Cannon/CannonBreechBlock";
import { MediumCannonBlocks } from "shared/blocks/blocks/Weaponry/Cannon/MediumCannonBlocks";
import { LaserEmitterBlock } from "shared/blocks/blocks/Weaponry/Laser/LaserEmitterBlock";
import { LaserLensBlock } from "shared/blocks/blocks/Weaponry/Laser/LaserLensBlock";
import { ArmoredMachineGunBarrels } from "shared/blocks/blocks/Weaponry/Machinegun/ArmoredMachineGunBarrels";
import { HeavyMachineGunBlocks } from "shared/blocks/blocks/Weaponry/Machinegun/HeavyMachineGunBlocks";
import { MachineGunAmmoBlocks } from "shared/blocks/blocks/Weaponry/Machinegun/MachineGunAmmoBlocks";
import { MachineGunBarrels } from "shared/blocks/blocks/Weaponry/Machinegun/MachineGunBarrels";
import { MachineGunLoader } from "shared/blocks/blocks/Weaponry/Machinegun/MachineGunLoaderBlock";
import { MachineGunMuzzleBrakes } from "shared/blocks/blocks/Weaponry/Machinegun/MachineGunMuzzleBrakes";
import { MediumMachineGunBlocks } from "shared/blocks/blocks/Weaponry/Machinegun/MediumMachineGunBlocks";
import { PlasmaGunBarrelBlock } from "shared/blocks/blocks/Weaponry/Plasma/PlasmaGunBarrelBlock";
import { PlasmaGunBlock } from "shared/blocks/blocks/Weaponry/Plasma/PlasmaGunBlock";
import { PlasmaSeparatorMuzzleBlock } from "shared/blocks/blocks/Weaponry/Plasma/PlasmaSeparatorMuzzleBlock";
import { PlasmaShotgunMuzzleBlock } from "shared/blocks/blocks/Weaponry/Plasma/PlasmaShotgunMuzzleBlock";
import { WorkLightBlock } from "shared/blocks/blocks/WorkLightBlock";
import { XRayPanelBlock } from "shared/blocks/blocks/XRayPanelBlock";
import { GameDefinitions } from "shared/data/GameDefinitions";
import type { BlockBuilder } from "shared/blocks/Block";

export const CreateSandboxBlocks = (di: DIContainer): BlockList => {
	const weapons: BlockBuilder[] = [
		// PlasmaCoilAcceleratorUpgradeBlock, //todo: remove later

		//laser stuff
		LaserLensBlock,
		LaserEmitterBlock,

		//plasma stuff
		PlasmaShotgunMuzzleBlock,
		PlasmaSeparatorMuzzleBlock,
		PlasmaGunBarrelBlock,
		PlasmaGunBlock,
		//PlasmaCoilAcceleratorUpgradeBlock, // No model yet?

		//cannon stuff
		CannonBreech,
		...CannonBases,
		...CannonBarrels,
		...MediumCannonBlocks,

		// machinegun stuff
		MachineGunLoader,
		...MachineGunAmmoBlocks,
		...HeavyMachineGunBlocks,
		...ArmoredMachineGunBarrels,
		...MachineGunBarrels,
		...MachineGunMuzzleBrakes,
		...MediumMachineGunBlocks,
	];

	const blocksArr: BlockBuilder[] = [
		...BuildingBlocks,
		...MechanicalBlocks,
		...GearboxBlocks,
		...BasicOperationBlocks,
		...BasicLogicGateBlocks,
		...WheelBlocks,
		...WingBlocks,
		...LampBlocks,
		WorkLightBlock,
		...RocketBlocks,
		SolidRocketMotorBlock,
		PropellerBlock,
		...ServoMotorBlocks,
		...TNTBlocks,
		...RopeBlocks,
		ExtinguisherBombBlock,
		IgniterBlock,
		FlareBlock,
		...PropellantBlocks,
		...HingeBlocks,
		...StringOperationBlocks,
		...LinearSliderBlocks,
		...ProximityBlocks,
		...TurnTables,
		...RandomAccessMemoryBlocks,

		PistonBlock,
		MotorBlock,
		ControlSurfaceBlock,
		RCSEngineBlock,
		DisconnectBlock,
		SuspensionBlock,
		BallastBlock,
		DozerBladeBlock,
		ParachuteBlock,
		ParagliderBlock,
		FlexTubeBlock,
		HeliumBlock,
		MagnetBlock,
		AttractorBlock,
		BracedShaftBlock,
		BearingShaftBlock,

		ScreenBlock,
		...LedDisplayBlocks,
		CustomDisplayBlock,
		TintBlock,
		SevenSegmentDisplayBlock,
		GaugeBlock,
		CameraBlock,
		ThermalCameraBlock,
		XRayPanelBlock,
		BeaconBlock,
		TextureBlock,
		SizeBlock,
		HandleBlock,
		TracerBlock,
		SynthesizerBlock,

		VehicleSeatBlock,
		...PassengerSeatBlocks,
		BackMountBlock,
		SpawnBlock,

		DelayBlock,
		ValueExtenderBlock,
		ValueDeltaBlock,
		DynamometerBlock,
		FallbackBlock,
		SingleImpulseBlock,
		ImpulseGeneratorBlock,
		PwmBlock,
		ImpulseExtenderBlock,
		CooldownBlock,
		RepeaterBlock,
		CounterBlock,
		TpsCounterBlock,
		PingSensor,
		LogicMemoryBlock,
		NonVolatileMemoryBlock,
		LogicMemoryLegacyBlock,
		StackMemoryBlock,
		QueueMemoryBlock,
		SortedQueueBlock,
		ReadonlyMemoryBlock,
		ReadonlyMemoryBlock16,
		RandomBlock,
		LogicOverclockBlock,
		LuaCircuitBlock,
		PIDControllerBlock,
		NumericalFilterBlock,
		SplineLerpBlock,
		SelfVectorToTarget,
		RelativeVectorBlock,
		PointToScreenSpaceBlock,
		NormalizedToAbsoluteBlock,

		TouchscreenBlock,
		AltimeterBlock,
		AblatorBlock,
		KeyboardBlock,
		KeySensorBlock,
		...ButtonBlocks,
		LinearEasingBlock,
		ControllerBlock,
		FlightControllerBlock,
		AngleSensorBlock,
		AngleOfAttackSensorBlock,
		GPSSensorBlock,
		ILSReceiverBlock,
		FireSensorBlock,
		BreakDetectorBlock,
		OwnerLocatorBlock,
		OwnerCameraLocatorBlock,
		GravitySensorBlock,
		MassSensorBlock,
		MouseSensorBlock,
		PhoneGyroSensorBlock,
		ChatSensorBlock,
		PlayerDetectorBlock,
		ClockTimeSensorBlock,
		JoystickSensorBlock,
		ControllerSensorBlock,
		RadioReceiverBlock,
		RadioTransmitterBlock,
		...RadarBlocks,
		ThermalSeekerBlock,
		IRSpotlightBlock,
		RadarWarningReceiver,
		LaserWarningSensorBlock,
		PhosphorBlock,
		AESARadar,
		SpeedometerBlock,
		LaserBlock,
		PhotocellBlock,
		FunctionBlock,
		HitchBlock,
		CouplingBlock,

		SpeakerBlock,
		TTSBlock,
		SoundLengthBlock,
		SoundFromIdBlock,
		...SoundEffectBlockCreator.all,

		...GuiBlocks,
		GuiStatBlock,

		...ParticleBlocks,

		GyroscopeBlock,
		...JetEngineBlocks,
		...GraviEngineBlocks,
	];

	// DEVELOPER ACCESS ONLY
	for (const devBlock of weapons) {
		blocksArr.push({
			...devBlock,
			requirements: BlockLimits.developersOnly,
		});
	}
	blocksArr.push(DevMeshBlock);
	blocksArr.push(DevShapeBlock);

	if (GameDefinitions.isTesting) {
		const testBlocks: readonly BlockBuilder[] = [...weapons];
		for (const block of testBlocks) {
			blocksArr.push(block);
		}
	}

	return BlockListBuilder.buildBlockList(blocksArr, di);
};
