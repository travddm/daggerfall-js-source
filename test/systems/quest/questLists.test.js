import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GUILD_GROUPS } from '../../../src/formats/factionFile.js';
import { QuestListsManager, registerQuestList, _resetQuestLists } from '../../../src/systems/quest/questLists.js';
import { createQuestBridge } from '../../../src/scenes/quest/questBridge.js';

// A mod's list with one Mages Guild quest. Its gate stands in for the mod's switch in the settings.
const LIST = 'GatedTestList';
const LIST_TABLE = [
  'schema: *name, group, membership, minReq, flag, notes',
  '',
  'GatedQuest, MagesGuild, N, 0, 0, a test row',
].join('\n');
const readListTable = (name) => (name === LIST ? LIST_TABLE : null);
const mages = GUILD_GROUPS.MagesGuild;

const quiet = (fn) => {
  const warn = console.warn;
  const log = console.log;
  console.warn = () => {};
  console.log = () => {};
  try {
    return fn();
  } finally {
    console.warn = warn;
    console.log = log;
  }
};

const questNames = (lists) => (lists.guilds.get(mages) ?? []).map((quest) => quest.name);

test('a list whose gate opens or closes after the load is read again at the next follow, and only then', () => {
  _resetQuestLists();
  let modOn = false;
  registerQuestList(LIST, () => modOn);
  const lists = quiet(() => new QuestListsManager({ readListTable }));
  assert.deepEqual(questNames(lists), [], 'the gate is shut at the load');
  assert.equal(
    quiet(() => lists.followListGates()),
    false,
    'nothing changed',
  );

  modOn = true;
  assert.equal(
    quiet(() => lists.followListGates()),
    true,
  );
  assert.deepEqual(questNames(lists), ['GatedQuest']);
  assert.equal(
    quiet(() => lists.followListGates()),
    false,
    'read once for the change',
  );

  modOn = false;
  assert.equal(
    quiet(() => lists.followListGates()),
    true,
  );
  assert.deepEqual(questNames(lists), [], 'the mod switched off takes its quests with it');
  _resetQuestLists();
});

test('the quest bridge every host builds follows the gates on its own tick', () => {
  _resetQuestLists();
  let modOn = false;
  registerQuestList(LIST, () => modOn);
  const now = 1000;
  const bridge = quiet(() =>
    createQuestBridge({
      data: { readListTable, getQuestSourceLines: () => null },
      classicSeconds: () => now,
      nowSeconds: () => now,
      worldSeconds: () => now,
      playerEntity: { name: 'Hero', gender: 'female', level: 1, skills: new Array(35).fill(40) },
      getReputation: () => 0,
    }),
  );
  assert.deepEqual(questNames(bridge.questLists), []);

  modOn = true;
  quiet(() => bridge.tick(1));
  assert.deepEqual(questNames(bridge.questLists), ['GatedQuest'], 'the switch reached the lists without a reload');
  _resetQuestLists();
});
