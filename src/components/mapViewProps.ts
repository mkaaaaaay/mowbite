import type {PlanProgress} from '@/lib/planProgress';
import type {MowerMap, Point} from '@/hooks/useMowerMap';
import type {Datum} from '@/lib/imagery';
import type {FitPose, PlanPiece} from '@/lib/mowPlan';
import type {MowerBody} from '@/lib/mowerBody';
import type {Obstacle} from '@/lib/obstacles';
import type {SimClock, SimFrame} from '@/lib/simulate';
import type {ReactNode} from 'react';
import type {At} from './mapFrame';

// the rest of the plan, with what's done of it and of which area where that's known
export type MapProgress = Pick<PlanProgress, 'todo'> & Partial<Pick<PlanProgress, 'done' | 'todoLength' | 'doneLength'>> & {areaId?: string};

export interface MapViewProps {
  map: MowerMap;
  mower?: {x: number; y: number; heading: number};
  // the emergency stop is active, some mower icons show it
  emergency?: boolean;
  selectedAreaId?: string | null;
  onSelectArea?: (id: string) => void;
  onMoveVertex?: (areaId: string, vertexIndex: number, x: number, y: number) => void;
  onDragStart?: () => void;
  // true while a point of an area is being dragged
  onDragging?: (on: boolean) => void;
  // a drag from an edge midpoint that turned into a pinch: undo the point it added
  onDragCancel?: () => void;
  onInsertVertex?: (areaId: string, vertexIndex: number, x: number, y: number) => void;
  onDeleteVertex?: (areaId: string, vertexIndex: number) => void;
  // takes the last change back, offered for a moment after a point was deleted
  onUndo?: () => void;
  // clicks report map coords instead of selecting (split line, new area)
  pickingPoints?: boolean;
  pendingPoints?: Point[];
  onCanvasClick?: (x: number, y: number) => void;
  onMovePending?: (index: number, x: number, y: number) => void;
  onInsertPending?: (index: number, x: number, y: number) => void;
  // a drag from the middle of the line's edge that turned into a pinch: the point it added goes again
  onRemovePending?: (index: number) => void;
  // fixed window around the mower instead of fitting the whole map, a button lets the map move freely
  follow?: boolean;
  // a button that keeps the map at the top of the page on a phone (MapControls)
  pin?: {on: boolean; onToggle: () => void};
  // while the mowing angle is being turned: the map as it was before, the ground stays like that until it's done
  stillMap?: MowerMap;
  // the map editor: points dragged or set snap onto the corners and edges of other areas nearby, a button switches it
  snap?: {on: boolean; onToggle: () => void};
  // the map editor: pictures standing by themselves (decorating), started from the map's settings in the garden style
  onDecorate?: () => void;
  // without the buttons on the map, the page has its own (recording on a phone held sideways)
  bare?: boolean;
  // its layers stay on the map on a phone too (a page the map fills)
  boxed?: boolean;
  followSpanMeters?: number;
  // following: the mower that much of the view above the middle (a page with something over the lower part)
  followShift?: number;
  // oldest first
  // the live trail in pieces (see useMowerTrack), finished pieces keep their identity
  track?: readonly (Point & {b?: boolean})[][];
  // a recorded job instead of the live trail, mowed parts solid, driving without blades dashed
  pastTrack?: {points: Point[]; blades: boolean}[];
  // while it drives the leftovers of the mow before: that mow's track, faded under the trail. Its cut counts in the
  // cut width too, so what's still left shows as gaps there until the passes fill them
  beforeTrack?: {points: Point[]; blades: boolean}[];
  // wheel / pinch zoom, drag to pan
  zoomable?: boolean;
  // mowing direction preview
  stripes?: Point[][];
  // the plan in pieces by what they are (the MowBite Planner tells): drawn in place of the stripes and loops, the
  // turns, the drives between the parts and the moves over its leftovers left out when switched off in the layer menu
  pieces?: PlanPiece[];
  // the outline passes of the mowing plan, drawn with the stripes
  loops?: Point[][];
  // the loops are paths as driven (the mower's plan), drawn without closing them: closed, the line back to the start
  // would cut across the area, even outside a bent one
  openLoops?: boolean;
  // the plan is drawn also with its layer switched off, while the mow angle is turned
  planAnyway?: boolean;
  // how far the current run got in the mower's plan: what's left is drawn, the planned part it has done only if
  // switched on in the layer menu (the track shows what it really drove)
  progress?: MapProgress;
  // shapes an edit would give (split pieces, merge result), drawn in two alternating colors
  preview?: Point[][];
  // click on the map where there's no area
  onClickEmpty?: () => void;
  // decorating (the map page): a tap sets a picture (armed) or picks one (ringed): one standing by itself (a pin) or an
  // area's. held a moment a pin goes along with the finger, an area stays as it is. outside of it pins take no taps
  decor?: {armed: boolean};
  // gps datum of the map, enables the aerial imagery option
  datum?: Datum;
  // numbers drawn in areas, e.g. mowing order
  orderLabels?: Record<string, number>;
  // the mower's body to draw with instead of its own (the editor guide shows the real edges of an example mower)
  bodyOverride?: MowerBody;
  // every layer shown, whatever the layer menu hides (the editor guide)
  allLayers?: boolean;
  // a made-up map (the editor guide): the garden's life stays off, it's the real garden's (its time, weather and runs)
  sample?: boolean;
  // drawn in this style instead of the one set (the editor guide shows both). real: the garden drawn realistic, on the
  // dashboard and the map tab
  mapStyle?: 'plain' | 'garden' | 'real';
  // the realistic map switched in the layers
  onReal?: (on: boolean) => void;
  // spots to point out, e.g. where an error happened (red, pulsing)
  markers?: Point[];
  // a marker tapped: its index, null to close
  onMarkerPick?: (index: number) => void;
  // poses where the planner found the mower's body sticking out, drawn as the body there
  bodySpots?: {x: number; y: number; yaw: number}[];
  // the planner's collision mode: where the body may go, the places it drove another way (m: left out there) and
  // where clean stripes still turned in the field
  bodySpace?: Point[][];
  fitPlaces?: {x: number; y: number; m: number; pose?: FitPose}[];
  // the place picked: the body drawn where it would have stuck out. A place with a pose can be picked, again: none
  fitPicked?: number | null;
  onFitPick?: (index: number | null) => void;
  turnPlaces?: Point[];
  // where the path jumps, a cross each
  jumpPlaces?: Point[];
  // after a run: where the body got into the safety distances, m how far
  marginPlaces?: {x: number; y: number; m: number}[];
  // start zoomed in around this point instead of showing the whole map
  focus?: Point;
  // how many m around the focus point, 12 if not given
  focusSpan?: number;
  // zoom and position are kept under this key while the app runs, e.g. across a visit to the settings
  viewKey?: string;
  // what the mower draws itself, e.g. the lines of an area recording
  overlay?: {points: Point[]; color: string; closed: boolean}[];
  // a drive of the plan the planner simulated (lib/simulate): the mower and its trail where its clock is, played back
  // without drawing the map again. in place of the live mower
  sim?: {frames: readonly SimFrame[]; clock: SimClock};
  // what that drive left unmowed, and where the controller would have given up (a cross each)
  leftPieces?: Point[][];
  navErrors?: Point[];
  // a layer of the page's own over the map and under the mower, in the map's meters (the calibration's lane and turns):
  // toScreen the point on the svg, scale its units per meter, k one unit at the zoom shown
  draw?: (at: At) => ReactNode;
  // what the obstacle sensors saw: its round on the ground and a sign of what it is, pulsing while just seen. one
  // can be picked by its sign, again: none
  obstacles?: Pick<Obstacle, 'id' | 'x' | 'y' | 'r' | 'kind' | 'last_t' | 'keep_out_r'>[];
  obstaclePicked?: number | null;
  onObstaclePick?: (id: number | null) => void;
}
