'use client';

import {CheckIcon, PencilIcon, RedoIcon, RouteIcon, UndoIcon} from '@/components/icons';
import {EDITOR_ART} from '../editorArt';
import Guide, {type GuideItem, type GuideStep} from '../Guide';
import styles from '../page.module.css';
import {useRpcMethods} from '@/hooks/useRpcMethods';
import {tr} from '@/lib/i18n';
import {usePlannerSettings} from '@/lib/mowerBody';
import {usePlatform} from '@/lib/mowerOs';
import {offersStrip, stripOffer} from '@/lib/narrowStrip';
import {RPC} from '@/lib/openmower';

// changing the map in the editor, step by step with a drawing for each
const STEPS: GuideStep[] = [
  {
    title: 'Edit the map',
    text: 'On the Map tab, tap an area: its points show up, and under the map you find its settings and tools. Nothing changes on the mower until you tap Save map. Until then, Undo takes back every step and Redo brings it back.',
  },
  {
    title: 'Area types',
    text: "Mowing areas are driven on and mowed, navigation areas only driven on (for example a path between two lawns), the mower doesn't go anywhere else. Obstacles such as beds lie inside a mowing area and are driven around. Decoration such as the beds around the lawn is only a picture on the map, and a draft is only a sketch: the mower ignores both.{strip}",
  },
  {
    title: 'Leaving areas out',
    text: "There are two ways to leave an area out: with don't mow, the mower still drives across it but doesn't mow it. Without the checkmark at active, it ignores the area completely and doesn't even drive on it (if it's standing on it, it can't get off). An inactive obstacle gets mowed over.",
  },
  {
    title: 'Edit points',
    text: 'Hold a point for a moment and drag it to where the edge really is. Drag the small dot between two points the same way, a new point appears there. To delete a point, tap it and then the trash button next to it.',
  },
  {
    title: 'Snapping',
    text: "If you drag or set a point close to another area's corner or edge, it snaps onto it, so the two meet without a gap. The magnet on the map turns snapping off, on a computer Alt places a single point freely.",
  },
  {
    title: 'Split area',
    text: 'Tap Split area, set points for a line across the area (start and end outside) and tap Apply split. Both parts keep their type and settings. With Cut out a shape you tap the corners of a shape inside the area instead, it becomes an area of its own.',
  },
  {
    title: 'Merge',
    text: 'Tap Merge and then the second area, then Apply merge under the map. The two have to touch or overlap. The new area keeps the name, type and settings of the one picked first. If the second one is of another type, the app says what that changes and asks once more: an obstacle merged into a mowing area gets mowed over.',
  },
  {
    title: 'Subtract',
    text: 'If an area lies over another one, for example a path over the lawn, pick the lawn, tap Subtract, then the path and Subtract under the map. The part under the path drops out of the lawn, the path stays as it is. If the path lies fully inside the lawn, it splits the rest in two.',
  },
  {
    title: 'Align',
    text: "For a whole edge at once: pick a bed, for example, tap Align, then the lawn next to it and Align under the map. The bed's corners close to the lawn move onto the lawn's edge, the slider sets how far away they may be at most. A mowing area stays as it is, unless both are mowing areas.",
  },
  {
    title: 'Reduce points',
    text: 'Recorded edges mostly have a point every 10 cm, which makes editing fiddly. Reduce points takes out the ones that barely change the shape. The slider sets how far the edge may move at most.',
  },
  {
    title: 'Mow angle',
    text: 'The mow angle is the direction of the lanes. With a mowing area picked, you set it with the slider (on a phone at the bottom of the map), − and + change it by 1°, and the map shows the lanes while you do. You can type it in under Mowing settings.',
  },
  {
    title: 'Mowing order',
    text: 'With no area picked (tap next to the areas, or All areas), the list of the areas under the map is the mowing order. With ↑ and ↓ an area comes earlier or later, and the numbers on the map change with it. This too only applies after Save map.',
  },
  {
    title: 'Real edges',
    text: "When recording, the mower keeps the path of its middle: that's the line. Its body reaches further though, up to the dashed line, the real edge. So the green strip between them is lawn too. The dashed line only shows with your mower's dimensions (Settings › The mower itself, its dimensions). No mower drove a line you drew by hand. For a mowing or navigation area, Drawn line sets what it is for the MowBite Planner: a hard edge that no part of the mower goes past, or the path of the mower's middle, like a recorded area. On MowBite OS a drawn obstacle has this choice too: a hard edge, or like a recorded obstacle, where the mower keeps its middle outside the line and its body may reach a little past it.",
  },
  {
    title: 'Simulate the drive',
    text: "With the MowBite Planner on the mower, Simulate the drive under Mowing settings drives the area's plan the way your mower would: with the mower's controller and the errors of GPS, wheels and drive. On the map you see what's left unmowed (orange), where the body gets into the safety distance (red) and how long it takes. The bar at the bottom of the map plays the drive back, faster or slower. Change something on the area and the result is gone, simulate again then.",
  },
  {
    title: 'Layers',
    text: 'Under "Layers", you choose what the map shows. Preset views are at the top, followed by the groups with their individual layers. With the menu open, you can also tap what you want to change right on the map. The color palettes "Vivid" and "Red-green safe" are in the map settings.',
  },
  {
    title: 'Map style',
    text: 'Pick the map style under the map layers, Map settings: Plain shows colored areas, Garden draws the garden from above (off until you pick it). In Garden, paths, obstacles and decoration get a picture matching their name. Select one to change it below the map under Picture on the map, along with its color, size, direction and the ground under it. Light and shadows, the season, the lawn growing back and a mowing edge can be turned on one by one. The layers also include "Realistic map", which applies to the dashboard and the Map tab. It shows the lawn the way it was mowed, and the plants from above. If your device can\'t display it, the map stays in the Garden style.',
  },
  {
    title: 'Decorate',
    text: "In the Garden style, you find Decorate in the map settings (layers on the map). It places pictures that stand freely on the map, such as a gnome, a lamp or a bench: tap one in the row under the map, then the spot on the map. Tap a picture with a ring to change its color, size and rotation, hold it to move it. Finish saves them on the mower, Cancel takes it all back. To the mower they are only pictures, it doesn't avoid them. You can also tap obstacles and paths to change how they look. Their shape and position on the map stay the same.",
  },
  {
    title: 'Where areas came from',
    text: "After the MowBite OS update with the more accurate map, the app asks how some areas and the dock were created. Anything recorded with MowBite OS moves to the correct place. Everything else stays where it is. The dashed line shows where it will end up. The mower won't drive on its own until everything is answered.",
  },
  {
    title: 'Save and backups',
    text: "Save map sends the map to the mower. With MowBite running as a container on the mower, the old map is backed up first: under the map at Backups (no area picked) Preview shows it and Restore brings it back. Backups and downloaded maps keep the mower's reference point (datum). If a map has a different reference point or none, the app warns you before restoring: its areas would be off.",
  },
].map((s, i) => ({...s, Art: EDITOR_ART[i]}));
// at the end of the area types where the mower has the switch for it
const STRIP_TEXT =
  'Some mowing areas are too narrow to turn around in. For these, turn on "Narrow strip" in the area\'s mowing settings. The mower then drives in forward and backs out with the blade stopped. The setting tells you whether it looks behind itself while doing so.';
// the last one where the mower backs up its map itself
const KEPT: GuideStep = {
  ...STEPS[STEPS.length - 1],
  text: '"Save map" sends the map to the mower. The mower backs up the previous map automatically before every change. It keeps up to 30 of the newest backups. You can create your own below the map under "Backups" (no area selected): enter a name and tap "Create backup". Your own stay until you delete them. "Preview" shows a backup, and "Restore" brings it back. The current map is backed up first, so you can always go back. If a backup says "no longer matches", it belongs to a different reference point and can\'t be restored. Downloaded maps also save their reference point. If a map from a file has a different one or none, the app warns you before restoring it.',
};

const tool = (icon: React.ReactNode, save = false) => <span className={[styles.tool, save ? styles.save : ''].join(' ')}>{icon}</span>;

const ITEMS: GuideItem[] = [
  {key: 'draw', title: 'Draw', text: 'A new area by tapping its corners on the map.', icon: () => tool(<PencilIcon size={20} />)},
  {key: 'record', title: 'Record', text: 'A new area by driving around it with the mower.', icon: () => tool(<RouteIcon size={20} />)},
  {key: 'undo', title: 'Undo', text: 'Takes the last change back, step by step up to the last save.', icon: () => tool(<UndoIcon size={20} />)},
  {key: 'redo', title: 'Redo', text: 'Brings back what Undo took back, until something else gets changed.', icon: () => tool(<RedoIcon size={20} />)},
  {key: 'save', title: 'Save map', text: 'Sends the map to the mower. Nothing changes on the mower until then.', icon: () => tool(<CheckIcon size={20} />, true)},
];

export default function EditorGuidePage() {
  const kept = !!useRpcMethods()?.has(RPC.mapBackupList);
  const strip = offersStrip(stripOffer(usePlannerSettings()?.settings, usePlatform())) ? ` ${tr(STRIP_TEXT)}` : '';
  const steps = STEPS.map((s) => ({...s, vars: {strip}}));
  return <Guide steps={kept ? [...steps.slice(0, -1), KEPT] : steps} items={ITEMS} itemsTitle="In the editor bar" done={{label: 'To the map', href: '/map'}} tallArt />;
}
