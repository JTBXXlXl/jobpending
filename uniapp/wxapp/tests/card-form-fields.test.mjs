import test from 'node:test'
import assert from 'node:assert/strict'
import { readPresentation as readFileSync } from '../scripts/theme-source.mjs'
import vm from 'node:vm'
import { applicationTitle, today } from '../src/domain.js'

for (const name of ['CardCreateDialog', 'CardEditDialog']) {
  const source = readFileSync(new URL(`../src/components/${name}.vue`, import.meta.url), 'utf8')
  function form(savedDraft = null) {
    const calls = []
    const script = source.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '')
    const context = {
      applicationTitle, today,
      ref: value => ({ value }), computed: fn => ({ get value() { return fn() } }), watch() {},
      defineProps: () => ({ cardId: 'card-id' }), defineEmits: () => () => {},
      readDraft: () => savedDraft, writeDraft() {}, clearDraft() {}, DRAFT_KEYS: { card: 'card' },
      resolveFormSaveState() {}, sanitizeSalaryInput: value => value, isValidSalaryInput: () => true,
      createOperationId: () => 'operation-id',
      coreApi: { createCard: async body => calls.push(body), editCard: async (_id, _version, body) => calls.push(body) },
    }
    vm.createContext(context)
    vm.runInContext(`${script}\n${name === 'CardEditDialog' ? 'version.value = 1;' : ''}\nglobalThis.form = { draft, error, save, editTitle, resetTitle, titleEditing, generatedTitle }`, context)
    return { ...context.form, calls }
  }

  test(`${name}: requires role and saves without a platform`, async () => {
    const state = form()
    state.draft.value.company = ' 有光科技 '
    await state.save()
    assert.equal(state.error.value, '请填写岗位')
    assert.equal(state.calls.length, 0)
    state.draft.value.role = '  产品经理  '
    await state.save()
    assert.equal(state.calls.length, 1)
    assert.equal(state.calls[0].role, '产品经理')
    assert.equal(state.calls[0].title, '有光科技·产品经理')
    assert.equal(state.calls[0].source, '')
  })

  test(`${name}: custom channel and chosen date are preserved`, async () => {
    const state = form()
    state.draft.value.company = '公司'
    state.draft.value.role = '工程师'
    state.draft.value.source = '  内部推荐  '
    state.draft.value.applied_on = '2026-12-01'
    await state.save()
    assert.equal(state.calls[0].title, '公司·工程师')
    assert.equal(state.calls[0].source, '内部推荐')
    assert.equal(state.calls[0].applied_on, '2026-12-01')
  })

  test(`${name}: blocks oversized generated title without truncating input`, async () => {
    const state = form()
    state.draft.value.company = '公'.repeat(120)
    state.draft.value.role = '岗位'
    await state.save()
    assert.match(state.error.value, /不能超过120/)
    assert.equal(state.calls.length, 0)
    assert.equal(state.draft.value.company.length, 120)
  })

  test(`${name}: company cannot be empty or whitespace`, async () => {
    for (const company of ['', '   ']) {
      const state = form()
      state.draft.value.company = company
      state.draft.value.role = '岗位'
      await state.save()
      assert.equal(state.error.value, '请填写公司')
      assert.equal(state.calls.length, 0)
    }
  })

  test(`${name}: title starts as text, updates live, and manual editing takes precedence`, async () => {
    const state = form()
    assert.equal(state.titleEditing.value, false)
    assert.equal(state.generatedTitle.value, '')
    state.draft.value.company = '公司'
    assert.equal(state.generatedTitle.value, '')
    state.draft.value.role = '岗位'
    assert.equal(state.generatedTitle.value, '公司·岗位')
    state.editTitle()
    assert.equal(state.titleEditing.value, true)
    assert.equal(state.draft.value.title, '公司·岗位')
    state.draft.value.title = '  自定义标题  '
    state.draft.value.role = '新岗位'
    await state.save()
    assert.equal(state.calls[0].title, '自定义标题')
  })

  test(`${name}: customized title cannot be whitespace`, async () => {
    const state = form()
    state.draft.value.company = '公司'
    state.draft.value.role = '岗位'
    state.editTitle()
    state.draft.value.title = '   '
    await state.save()
    assert.equal(state.error.value, '请填写标题')
    assert.equal(state.calls.length, 0)
  })

  test(`${name}: reset title restores automatic mode and saves the latest company/role`, async () => {
    const state = form()
    state.draft.value.company = '公司'
    state.draft.value.role = '岗位'
    state.editTitle()
    state.draft.value.title = '自定义'
    state.resetTitle()
    assert.equal(state.generatedTitle.value, '公司·岗位')
    assert.equal(state.titleEditing.value, false)
    assert.equal(state.draft.value.title_customized, false)
    state.draft.value.role = '新岗位'
    assert.equal(state.generatedTitle.value, '公司·新岗位')
    await state.save()
    assert.equal(state.calls[0].title, '公司·新岗位')
    state.editTitle()
    assert.equal(state.draft.value.title, '公司·新岗位')
  })

  if (name === 'CardCreateDialog') {
    test('new record defaults to today but restored draft keeps its selected date', () => {
      assert.equal(form().draft.value.applied_on, today())
      assert.equal(form({ applied_on: '2026-12-01' }).draft.value.applied_on, '2026-12-01')
    })
  }

  test(`${name}: labels and placeholder agree with field requirements`, () => {
    assert.match(source, />岗位 \*</)
    assert.match(source, />投递渠道</)
    assert.match(source, />工作地点</)
    assert.match(source, /ApplicationChannelField class="channel-input" v-model="draft.source"/)
    assert.match(source, /v-if="titleEditing" class="title-input-box"/)
    assert.match(source, /class="title-preview"/)
  })
}

test('generated title trims fields and joins without extra separators', () => {
  assert.equal(applicationTitle({ company: '公司', role: '岗位' }), '公司·岗位')
  assert.equal(applicationTitle({ company: '', role: ' 岗位 ' }), '岗位')
  assert.equal(applicationTitle(), '')
})

test('channel dropdown supports all presets, free input, and clearing', () => {
  const source = readFileSync(new URL('../src/components/ApplicationChannelField.vue', import.meta.url), 'utf8')
  const script = source.match(/<script setup>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '')
  const values = []
  const context = { ref: value => ({ value }), defineOptions() {}, defineProps() {}, defineEmits: () => (_event, value) => values.push(value) }
  vm.createContext(context)
  vm.runInContext(`${script}\nglobalThis.field = { options, open, choose, input }`, context)
  const field = context.field
  assert.deepEqual(Array.from(field.options), ['Boss直聘', '智联招聘', '前程无忧', '58同城'])
  for (const option of field.options) {
    field.open.value = true
    field.choose(option)
    assert.equal(values.at(-1), option)
    assert.equal(field.open.value, false)
  }
  field.input({ detail: { value: '内推渠道' } })
  assert.equal(values.at(-1), '内推渠道')
  field.input({ detail: { value: '' } })
  assert.equal(values.at(-1), '')
})
