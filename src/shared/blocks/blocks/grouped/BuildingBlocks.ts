import { BlockCreation } from "shared/blocks/BlockCreation";
import { BlockLimits } from "shared/blocks/BlockLimits";
import type { BlockBuildersWithoutIdAndDefaults } from "shared/blocks/Block";

const blocks: BlockBuildersWithoutIdAndDefaults = {
	block: {
		limitFamily: "basic",
		displayName: "Block",
		description: "Makes you question why every engineering game has it",
		weldRegionsSource: BlockCreation.WeldRegions.fAutomatic("cube"),
		search: { aliases: ["beam2x1", "beam 2x1", "beam3x1", "beam 3x1", "beam4x1", "beam 4x1"] },
	},
	truss: {
		displayName: "Truss",
		description: "Climbable and veeeery cool.",

		weldRegionsSource: BlockCreation.WeldRegions.fAutomatic("cube"),
	},
	trussunsupported: {
		displayName: "Unsupported truss",
		description: "Climbable, but less cool than the ~normal~ one",

		weldRegionsSource: BlockCreation.WeldRegions.fAutomatic("cube"),
	},
	scalabletruss1: {
		displayName: "Scalable truss 1",
		description: "Maybe climbable, possible cool, actually scalable. Empty variant",

		weldRegionsSource: BlockCreation.WeldRegions.fAutomatic("cube"),
	},
	scalabletruss2: {
		displayName: "Scalable truss 2",
		description: "Maybe climbable, possible cool, actually scalable. Somewhat empty variant",

		weldRegionsSource: BlockCreation.WeldRegions.fAutomatic("cube"),
	},
	scalabletruss3: {
		displayName: "Scalable truss 3",
		description: "Maybe climbable, possible cool, actually scalable. Kinda empty variant",

		weldRegionsSource: BlockCreation.WeldRegions.fAutomatic("cube"),
	},
	halfblock: {
		limitFamily: "basic",
		displayName: "Half Block",
		description: "Like a block, but with a small caveat...",
	},

	angledmirror: {
		displayName: "Mirror Wedge",
		description: "A mirror for lasers, but its a triangle.",
		search: { partialAliases: ["laser", "wedge"] },
	},
	mirror: {
		displayName: "Mirror Pane",
		description: "A flat mirror. It disapproves of lasers by reflecting them.",
		search: { partialAliases: ["laser", "plate"] },
	},
};

const balls: BlockBuildersWithoutIdAndDefaults = {
	ball: {
		displayName: "Ball",
		description: "it could be a cannon ball.. Or anything else, really..",
		search: { partialAliases: ["circle", "sphere"] },
	},
	hollowball: {
		displayName: "Hollow Ball",
		description: "Is it useful? No idea!",
		search: { partialAliases: ["circle", "sphere"] },
	},

	halfball: {
		displayName: "Half Ball",
		description: "It's rolling around.. half of the time..",
		search: { partialAliases: ["circle", "sphere"] },
	},
	hollowhalfball: {
		displayName: "Hollow Half Ball",
		description: "The MOON is made of CHEESE and THIS is made of HOPES and DREAMS.",
		search: { partialAliases: ["circle", "sphere"] },
	},

	quarterball: {
		displayName: "Quarter Ball",
		description: "It's like a huge melon slice..",
		search: { partialAliases: ["circle", "sphere"] },
	},
	hollowquarterball: {
		displayName: "Hollow Quarter Ball",
		description: "Sorry, I was hungry. I ate the insides.",
		search: { partialAliases: ["circle", "sphere"] },
	},

	ball8: {
		displayName: "1/8 Ball",
		description: "Did you ever hear of number's diet? I once saw 1/8 ball.",
		search: { partialAliases: ["circle", "sphere"] },
		mirror: { behaviour: "tetra" },
	},
	hollowball8: {
		displayName: "Hollow 1/8 Ball",
		description: "There must be a joke about the name, but I can't figure it out..",
		search: { partialAliases: ["circle", "sphere"] },
		mirror: { behaviour: "tetra" },
	},
};

const beams: BlockBuildersWithoutIdAndDefaults = {
	beam2x1: {
		limitFamily: "basic",
		displayName: "Beam 2x1",
		description: "A block, but 2x1!",
		hidden: true,
	},
	beam3x1: {
		limitFamily: "basic",
		displayName: "Beam 3x1",
		description: "A block, but 3x1!!",
		hidden: true,
	},
	beam4x1: {
		limitFamily: "basic",
		displayName: "Beam 4x1",
		description: "A block, but 4x1!!!",
	},
};

const grates: BlockBuildersWithoutIdAndDefaults = {
	meshgrate: {
		displayName: "Mesh Grate",
		description: "A fence that is lying down",
		weldRegionsSource: BlockCreation.WeldRegions.fAutomatic("cube"),
		search: { partialAliases: ["grating", "wire", "fence", "net"] },
	},
	gridgrate: {
		displayName: "Grid Grate",
		description: "Do not drop your keys here",
		weldRegionsSource: BlockCreation.WeldRegions.fAutomatic("cube"),
		search: { partialAliases: ["grating", "walkway", "floor"] },
	},
	bargrate: {
		displayName: "Bar Grate",
		description: "Goes well with a drain, or a prison",
		weldRegionsSource: BlockCreation.WeldRegions.fAutomatic("cube"),
		search: { partialAliases: ["grating", "drain", "vent", "grille"] },
	},
};

const cornerWedges: BlockBuildersWithoutIdAndDefaults = {
	concavecornerwedge: {
		displayName: "Concave Corner Wedge",
		description: "The convex corner wedge, but concave",

		mirror: { behaviour: "cornerwedge" },
	},
	convexcornerwedge: {
		displayName: "Convex Corner Wedge",
		description: "The concave corner wedge, but convex",

		mirror: { behaviour: "cornerwedge" },
	},
	cornerwedge1x1: {
		displayName: "Corner Wedge",
		description: "A simple corner wedge",

		mirror: { behaviour: "cornerwedge" },
		search: {
			aliases: [
				"cornerwedge2x1",
				"corner wedge 2x1",
				"cornerwedge3x1",
				"corner wedge 3x1",
				"cornerwedge4x1",
				"corner wedge 4x1",
			],
		},
	},
	cornerwedge2x1: {
		displayName: "Corner Wedge 2x1",
		description: "A simple corner weedge",
		hidden: true,

		mirror: { behaviour: "cornerwedge" },
	},
	cornerwedge3x1: {
		displayName: "Corner Wedge 3x1",
		description: "A simple corner weeedge",
		hidden: true,

		mirror: { behaviour: "cornerwedge" },
	},
	cornerwedge4x1: {
		displayName: "Corner Wedge 4x1",
		description: "A simple corner weeeedge",
		hidden: true,

		mirror: { behaviour: "cornerwedge" },
	},
	innercorner: {
		displayName: "Inner Corner",
		description: "An inner corner. Long ago it was called an Inner Wedge.. Good times!",

		mirror: { behaviour: "offset270" },
	},
	innertetra: {
		displayName: "Inner Tetra",
		description: "This name was chosen just to make the searching more inconvenient",

		mirror: { behaviour: "innertetra" },
		search: {
			aliases: [
				"innertetra2x1",
				"inner tetra 2x1",
				"innertetra3x1",
				"inner tetra 3x1",
				"innertetra4x1",
				"inner tetra 4x1",
			],
		},
	},
	innertetra2x1: {
		displayName: "Inner Tetra 2x1",
		description: "This name was chosen just to make the searching 2 times inconvenient",
		hidden: true,

		mirror: { behaviour: "innertetra" },
	},
	innertetra3x1: {
		displayName: "Inner Tetra 3x1",
		description: "This name was chosen just to make the searching 3 times inconvenient",
		hidden: true,

		mirror: { behaviour: "innertetra" },
	},
	innertetra4x1: {
		displayName: "Inner Tetra 4x1",
		description: "This name was chosen just to make the searching 4 times inconvenient",
		hidden: true,

		mirror: { behaviour: "innertetra" },
	},
	tetrahedron: {
		displayName: "Tetrahedron",
		description: "The simplest polyhedron, the faces of which are four triangles",
		search: {
			aliases: [
				"tetrahedron2x1",
				"tetrahedron 2x1",
				"tetrahedron3x1",
				"tetrahedron 3x1",
				"tetrahedron4x1",
				"tetrahedron 4x1",
			],
			partialAliases: ["triangle wedge"],
		},
		mirror: { behaviour: "tetra" },
	},
	tetrahedron2x1: {
		displayName: "Tetrahedron 2x1",
		description: "The simplest polyhedron, with four triangle faces, but slightly longer",
		hidden: true,
		mirror: { behaviour: "tetra" },
	},
	tetrahedron3x1: {
		displayName: "Tetrahedron 3x1",
		description: "The simplest polyhedron, whose faces are four triangles, but much longer",
		hidden: true,
		mirror: { behaviour: "tetra" },
	},
	tetrahedron4x1: {
		displayName: "Tetrahedron 4x1",
		description: "The simplest polyhedron, four triangle faces, but unfathomably longer",
		hidden: true,
		mirror: { behaviour: "tetra" },
	},
	orthoscheme: {
		displayName: "Orthoscheme",
		description: "Math is really bad at naming things",
		mirror: { behaviour: "normal", replacementId: "orthoschememirrored" },
	},
	orthoschememirrored: {
		displayName: "Orthoscheme (Mirrored)",
		description: "Math is really bad at naming things, but flipped",
		mirror: { behaviour: "normal", replacementId: "orthoscheme" },
	},
	tetraround: {
		displayName: "Tetra Round",
		description: "A rounded version of the tetrahedron",

		mirror: { behaviour: "cornerwedge" },
	},
	halfcornerwedge1x1: {
		displayName: "Half Corner Wedge",
		description: "A corner wedge, but it's.. half.. the size?",

		mirror: { behaviour: "normal", replacementId: "halfcornerwedge1x1mirrored" },
		search: {
			aliases: [
				"halfcornerwedge2x1",
				"half corner wedge 2x1",
				"halfcornerwedge3x1",
				"half corner wedge 3x1",
				"halfcornerwedge4x1",
				"half corner wedge 4x1",
			],
		},
	},
	halfcornerwedge2x1: {
		displayName: "Half Corner Wedge 2x1",
		description: "A corner wedge 2x1, but it's.. half.. the size?",
		hidden: true,

		mirror: { behaviour: "normal", replacementId: "halfcornerwedge2x1mirrored" },
	},
	halfcornerwedge3x1: {
		displayName: "Half Corner Wedge 3x1",
		description: "A corner wedge 3x1, but it's.. half.. the size?",
		hidden: true,

		mirror: { behaviour: "normal", replacementId: "halfcornerwedge3x1mirrored" },
	},
	halfcornerwedge4x1: {
		displayName: "Half Corner Wedge 4x1",
		description: "It stopped making any sense..",
		hidden: true,

		mirror: { behaviour: "normal", replacementId: "halfcornerwedge4x1mirrored" },
	},
	halfcornerwedge1x1mirrored: {
		displayName: "Half Corner Wedge (Mirrored)",
		description: "Same halved corner wedge, but mirrored!",

		mirror: { behaviour: "normal", replacementId: "halfcornerwedge1x1" },
		search: {
			aliases: [
				"halfcornerwedge2x1mirrored",
				"half corner wedge 2x1 (mirrored)",
				"halfcornerwedge3x1mirrored",
				"half corner wedge 3x1 (mirrored)",
				"halfcornerwedge4x1mirrored",
				"half corner wedge 4x1 (mirrored)",
			],
		},
	},
	halfcornerwedge2x1mirrored: {
		displayName: "Half Corner Wedge 2x1 (Mirrored)",
		description: "Same halved corner wedge, but mirrored!",
		hidden: true,

		mirror: { behaviour: "normal", replacementId: "halfcornerwedge2x1" },
	},
	halfcornerwedge3x1mirrored: {
		displayName: "Half Corner Wedge 3x1 (Mirrored)",
		description: "Same halved corner wedge, but mirrored!",
		hidden: true,

		mirror: { behaviour: "normal", replacementId: "halfcornerwedge3x1" },
	},
	halfcornerwedge4x1mirrored: {
		displayName: "Half Corner Wedge 4x1 (Mirrored)",
		description: "Same halved corner wedge, but mirrored!",
		hidden: true,

		mirror: { behaviour: "normal", replacementId: "halfcornerwedge4x1" },
	},
	cutconcavecornerwedge: {
		displayName: "Cut Concave Corner Wedge",
		description: "Waxed Lightly Weathered Cut Copper Stairs",
	},
	inversecutconcavecornerwedge: {
		displayName: "Inverse Cut Concave Corner Wedge",
		description: "Waxed Lightly Weathered Cut Copper Stairs, but longer name",
	},
	// cutconcavecornerwedgemirrored: {
	// 	displayName: "Cut Concave Corner Wedge (Mirrored)",
	// 	description: "Waxed Lightly Weathered Cut Copper Stairs again?",
	// },
	// inversecutconcavecornerwedgemirrored: {
	// 	displayName: "Inverse Cut Concave Corner Wedge (Mirrored)",
	// 	description: "Waxed Lightly Weathered Cut Copper Stairs, but an EVEN longer name???",
	// },
};

const cones: BlockBuildersWithoutIdAndDefaults = {
	cone: {
		displayName: "Cone",
		description: "Filled with weird geometry jokes. Sadly, no ice cream",
	},
	conehalf: {
		displayName: "Cone Half",
		description: "Half of a cone, surprisingly",
	},
	conequarter: {
		displayName: "Cone Quarter",
		description: "What do you evene expect from thsi",
	},

	halfcone: {
		displayName: "Half Cone",
		description: "Not to be confused with cone half",
	},
	cutcone: {
		displayName: "Cut Cone",
		description: "Filled with weird geome",
	},
	halfcutcone: {
		displayName: "Half Cut Cone",
		description: "Half Filled with weird geome",
	},
	hollowcutcone: {
		displayName: "Hollow Cut Cone",
		description: "It's about time",
	},
	halfhollowcutcone: {
		displayName: "Half Hollow Cut Cone",
		description: "It's about half time",
	},
	quarterhollowcutcone: {
		displayName: "Quarter Hollow Cut Cone",
		description: "It's about quarter time",
		mirror: { behaviour: "cornerwedge" },
	},
	offsetcone: {
		displayName: "Offset Cone",
		description: "Melted Cone",
	},
	coneparabolic: {
		displayName: "Cone (Parabolic)",
		description: "rocket cone",
	},
	hollowconeparabolic: {
		displayName: "Hollow Cone (Parabolic)",
		description: "hollow rocket cone",
	},
	hollowcone: {
		displayName: "Hollow Cone",
		description: "Finally, ice cream jokes are on the menu",
	},
	hollowconehalf: {
		displayName: "Hollow Cone Half",
		description: "Half of something useful",
	},
	hollowconequarter: {
		displayName: "Hollow Cone Quarter",
		description: "Quarter of something useful",
		mirror: { behaviour: "cornerwedge" },
	},
	hollowconeparabolichalf: {
		displayName: "Hollow Cone Half (Parabolic)",
		description: "Half hollow rocket cone",
	},
	coneparabolichalf: {
		displayName: "Cone Half (Parabolic)",
		description: "Half rocket cone",
	},
};

const cylinders: BlockBuildersWithoutIdAndDefaults = {
	cylinder1x1: {
		displayName: "Cylinder",
		description: "A simple cylinder",
		rims: { part: "cy", sides: 24 },
		search: {
			aliases: ["cylinder1x2", "cylinder 1x2", "cylinder2x1", "cylinder 2x1", "cylinder2x2", "cylinder 2x2"],
		},
	},
	cylinder1x2: {
		displayName: "Cylinder 1x2",
		description: "A not-so-simple cylinder",
		rims: { part: "cy", sides: 24 },
		hidden: true,
	},
	cylinder2x1: {
		displayName: "Cylinder 2x1",
		description: "A wider sibling of 1x1 cylinder",
		rims: { part: "cy", sides: 24 },
		hidden: true,
	},
	cylinder2x2: {
		displayName: "Cylinder 2x2",
		description: "A bigger sibling of 2x1 cylinder",
		rims: { part: "cy", sides: 24 },
		hidden: true,
	},
	halfcylinder1x1: {
		displayName: "Half Cylinder",
		description: "A half of a sibling of 1x1 cylinder",
		search: {
			aliases: [
				"halfcylinder1x2",
				"half cylinder 1x2",
				"halfcylinder2x1",
				"half cylinder 2x1",
				"halfcylinder2x2",
				"half cylinder 2x2",
			],
		},
	},
	halfcylinder1x2: {
		displayName: "Half Cylinder 1x2",
		description: "A bigger half of a sibling of 1x1 cylinder",
		hidden: true,
	},
	halfcylinder2x1: {
		displayName: "Half Cylinder 2x1",
		description: "Same as 1x2 half cylinder but wider",
		hidden: true,
	},
	halfcylinder2x2: {
		displayName: "Half Cylinder 2x2",
		description: "Same as 1x2 half cylinder but wider and longer",
		hidden: true,
	},
	quartercylinder: {
		displayName: "Quarter Cylinder",
		description: "Like a cylinder but cilynder",
		mirror: { behaviour: "hcylquart" },
	},

	hollowcylinder: {
		displayName: "Hollow Cylinder",
		description: "A complicated cylinder",
		search: { partialAliases: ["tube", "pipe"] },
	},
	rigidtube: {
		displayName: "Rigid Tube",
		description: "One ribbed segment of tube that keeps its shape",
		search: { partialAliases: ["tube", "pipe", "hose", "duct"] },
	},
	hollowcylinderhalf: {
		displayName: "Hollow Cylinder Half",
		description: "Almost a complicated cylinder",
		search: { partialAliases: ["tube", "pipe"] },
	},
	hollowcylinderquarter: {
		displayName: "Hollow Cylinder Quarter",
		description: "Not really a complicated cylinder",
		mirror: { behaviour: "hcylquart" },
		search: { partialAliases: ["tube", "pipe"] },
	},
	hollowcylinder90: {
		displayName: "Hollow Cylinder (90 degrees)",
		description: "A bended hollow tube for all your sewer needs",
		search: { partialAliases: ["tube", "pipe"] },
	},
	cylinder90: {
		displayName: "Cylinder (90 degrees)",
		description: "A bended tube NOT for all your sewer needs",
		search: { partialAliases: ["tube", "pipe"] },
	},
	hollowcylinder90verticalhalf: {
		displayName: "Vertical Half Hollow Cylinder (90 degrees)",
		description: "A vertical half of a bended hollow tube",
		search: { partialAliases: ["tube", "pipe", "macaroni"] },
		mirror: { behaviour: "hcylvertical" },
	},
	cylinder90verticalhalf: {
		displayName: "Vertical Half Cylinder (90 degrees)",
		description: "A vertical half of a bended tube",
		search: { partialAliases: ["tube", "pipe", "macaroni"] },
		mirror: { behaviour: "hcylvertical" },
	},
	hollowcylinder90horizontalhalf: {
		displayName: "Horizontal Half Hollow Cylinder (90 degrees)",
		description: "A horizontal half of a bended hollow tube",
		search: { partialAliases: ["tube", "pipe", "macaroni"] },
		mirror: { behaviour: "hcylvertical" },
	},
	cylinder90horizontalhalf: {
		displayName: "Horizontal Half Cylinder (90 degrees)",
		description: "A horizontal half of a bended tube",
		search: { partialAliases: ["tube", "pipe", "macaroni"] },
		mirror: { behaviour: "hcylvertical" },
	},

	hollowcylinderbig90: {
		displayName: "Big Hollow Cylinder (90 degrees)",
		description: "A beeg bended hollow tube for all your sewer needs",
		search: { partialAliases: ["tube", "pipe", "macaroni"] },
	},
	cylinderbig90: {
		displayName: "Big Cylinder (90 degrees)",
		description: "A beeg bended tube NOT for all your sewer needs",
		search: { partialAliases: ["tube", "pipe", "macaroni"] },
	},
	hollowcylinderbig90verticalhalf: {
		displayName: "Vertical Half Big Hollow Cylinder (90 degrees)",
		description: "A big vertical half of a bended hollow tube",
		search: { partialAliases: ["tube", "pipe", "macaroni"] },
		mirror: { behaviour: "hcylvertical" },
	},
	cylinderbig90verticalhalf: {
		displayName: "Vertical Half Big Cylinder (90 degrees)",
		description: "A big vertical half of a bended tube",
		search: { partialAliases: ["tube", "pipe", "macaroni"] },
		mirror: { behaviour: "hcylvertical" },
	},
	hollowcylinderbig90horizontalhalf: {
		displayName: "Horizontal Half Big Hollow Cylinder (90 degrees)",
		description: "A big horizontal half of a bended hollow tube",
		search: { partialAliases: ["tube", "pipe", "macaroni"] },
		mirror: { behaviour: "hcylvertical" },
	},
	cylinderbig90horizontalhalf: {
		displayName: "Horizontal Half Big Cylinder (90 degrees)",
		description: "A big horizontal half of a bended tube",
		search: { partialAliases: ["tube", "pipe", "macaroni"] },
		mirror: { behaviour: "hcylvertical" },
	},

	cylinderto1x1cubeconnector: {
		displayName: "Cylinder To 1x1 Cube Connector",
		description: "A connector to connect your cylinder and cube connections",
	},
	cylinderto2x1cubeconnector: {
		displayName: "Cylinder To 2x1 Cube Connector",
		description: "A connector to connect your cylinder and cube connections but wide",
	},
	cylinderto2x2cubeconnector: {
		displayName: "Cylinder To 2x2 Cube Connector",
		description: "A connector to connect your cylinder and cube connections but big",
	},
	cylinderto2x4cubeconnector: {
		displayName: "Cylinder To 2x4 Cube Connector",
		description: "A connector to connect your cylinder and cube connections but bigger",
	},
	halfcylinderto1x1cubeconnector: {
		displayName: "Half Cylinder To 1x1 Cube Connector",
		description: "A connector to connect your cylinder and cube connections but halved",
	},
	halfcylinderto1xhalfcubeconnector: {
		displayName: "Half Cylinder To 1xHalf Cube Connector",
		description: "A connector, but I'm getting tired of making the descriptions",
	},
	halfcylinderto2x2cubeconnector: {
		displayName: "Half Cylinder To 2x2 Cube Connector",
		description: "A connector to connect things",
	},
	halfcylinderto2x1cubeconnector: {
		displayName: "Half Cylinder To 2x1 Cube Connector",
		description: "A connector but wife left me",
	},

	cylinderto2x2cubehollowconnector: {
		displayName: "Cylinder To 2x2 Cube Hollow Connector",
		description: "A connector for cylinder and cube connections but big and hollow",
	},
	cylinderto2x4cubehollowconnector: {
		displayName: "Cylinder To 2x4 Cube Hollow Connector",
		description: "A connector for cylinder and cube connections but bigger but hollow",
	},
	halfcylinderto2x2cubehollowconnector: {
		displayName: "Half Cylinder To 2x2 Cube Hollow Connector",
		description: "A connector to connect things but hollow",
	},
	halfcylinderto2x1cubehollowconnector: {
		displayName: "Half Cylinder To 2x1 Cube Hollow Connector",
		description: "A connector but wife left me but hollow",
	},

	cylinderto1x1cubehollowconnector: {
		displayName: "Cylinder To 1x1 Cube Hollow Connector",
		description: "A connector to connect your cylinder and cube connections but hollow",
	},
	cylinderto2x1cubehollowconnector: {
		displayName: "Cylinder To 2x1 Cube Hollow Connector",
		description: "A connector for cylinder and cube connections but wide but hollow",
	},
	halfcylinderto1x1cubehollowconnector: {
		displayName: "Half Cylinder To 1x1 Cube Hollow Connector",
		description: "A connector for cylinder and cube connections but halved but hollow",
	},
	halfcylinderto1xhalfcubehollowconnector: {
		displayName: "Half Cylinder To 1xHalf Cube Hollow Connector",
		description: "A connector, but I'm getting tired of the descriptions, but hollow",
	},
	hollowcylinder1hole: {
		displayName: "Hollow Cylinder 1 Hole",
		description: "A simple hollow cylinder 1 hole",
	},
	hollowcylinder2holes: {
		displayName: "Hollow Cylinder 2 Holes",
		description: "A simple hollow cylinder 2 holes",
	},
	hollowcylinder4holes: {
		displayName: "Hollow Cylinder 4 Holes",
		description: "A simple hollow cylinder 4 holes",
	},
	// Only called this because of support for NOE, otherwise called (HollowCylinderCut)
	hollowtruncatedcylinder1x1: {
		displayName: "Hollow Cut Cylinder",
		description: "A hollow cylinder cut at a 45 degree angle",
	},
	cutcylinder: {
		displayName: "Cut Cylinder",
		description: "A cylinder cut at a 45 degree angle",
	},
};

const wedges: BlockBuildersWithoutIdAndDefaults = {
	concaveprism: {
		displayName: "Concave Prism",
		description: "The convex prism, but concave",

		mirror: { behaviour: "offset180" },
	},
	convexprism: {
		displayName: "Convex Prism",
		description: "The concave prism, but convex",

		mirror: { behaviour: "offset180" },
	},
	concaveprismoutercorner: {
		displayName: "Concave Prism Outer Corner",
		description: "The convex prism outer corner, but concave",

		mirror: { behaviour: "cornerwedge" },
	},
	concaveprisminnercorner: {
		displayName: "Concave Prism Inner Corner",
		description: "The convex prism inner con- wait we don't have that block",

		mirror: { behaviour: "cornerwedge" },
	},
	convexprismoutercorner: {
		displayName: "Convex Prism Outer Corner",
		description: "The concave prism outer corner, but convex",

		mirror: { behaviour: "cornerwedge" },
	},
	circularcornerwedge: {
		displayName: "Circular Corner Wedge",
		description: "what",

		mirror: { behaviour: "offset180", replacementId: "circularcornerwedgemirrored" },
	},
	circularcornerwedgemirrored: {
		displayName: "Circular Corner Wedge (Mirrored)",
		description: "what",

		mirror: { behaviour: "offset180", replacementId: "circularcornerwedge" },
	},
	pyramid: {
		displayName: "Pyramid",
		description: "triangel",
	},
	wedge1x1: {
		limitFamily: "basic",
		displayName: "Wedge",
		description: "A simple wedge",
		search: { aliases: ["wedge1x2", "wedge 1x2", "wedge1x3", "wedge 1x3", "wedge1x4", "wedge 1x4"] },
	},
	wedge1x2: {
		limitFamily: "basic",
		displayName: "Wedge 1x2",
		description: "A longer wedge",
		hidden: true,
	},
	wedge1x3: {
		limitFamily: "basic",
		displayName: "Wedge 1x3",
		description: "A longer longer wedge",
		hidden: true,
	},
	wedge1x4: {
		limitFamily: "basic",
		displayName: "Wedge 1x4",
		description: "A loooonger wedge",
		hidden: true,
	},
	halfwedge1x1: {
		displayName: "Half Wedge",
		description: "A wedge 1x1, but it's.. half.. the size?",
		search: {
			aliases: [
				"halfwedge1x2",
				"half wedge 1x2",
				"halfwedge1x3",
				"half wedge 1x3",
				"halfwedge1x4",
				"half wedge 1x4",
			],
		},
	},
	halfwedge1x2: {
		displayName: "Half Wedge 1x2",
		description: "A wedge 1x2, but it's.. half.. the size?",
		hidden: true,
	},
	halfwedge1x3: {
		displayName: "Half Wedge 1x3",
		description: "A wedge 1x3, but it's.. half.. the size?",
		hidden: true,
	},
	halfwedge1x4: {
		displayName: "Half Wedge 1x4",
		description: "A wedge 1x4, but it's.. half.. the size?",
		hidden: true,
	},
	hollowwedge1: {
		displayName: "Hollow Wedge 1/2",
		description: "I eated half of it",
	},
	hollowwedge2: {
		displayName: "Hollow Wedge 1/4",
		description: "I eated 3/4 of it",
	},
	hollowwedge3: {
		displayName: "Hollow Wedge 1/8",
		description: "I eated 7/8ths of it",
	},
};

const random: BlockBuildersWithoutIdAndDefaults = {
	bolthead: {
		displayName: "Bolt head",
		description: "Why? No idea, but you have it so be happy. or else.",
	},
	makster: {
		displayName: "Makster",
		description: "Crustacean Gaming",
		limit: 0,
		requirements: BlockLimits.grantedOnly,
	},
};

const list: BlockBuildersWithoutIdAndDefaults = {
	...blocks,
	...balls,
	...beams,
	...grates,
	...cornerWedges,
	...cones,
	...cylinders,
	...wedges,
	...random,
};
export const BuildingBlocks = BlockCreation.arrayFromObject(list);
