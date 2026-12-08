import * as XLSX from 'xlsx'
import ExcelJS from 'exceljs'

/** TG表記の選択肢 */
export const SHAREST_TG_OPTIONS = [
  '個人全体',
  '男女 4～12才',
  '男女 13～19才',
  '男女 20才以上',
  '男 20～34才',
  '男 35～49才',
  '男 50才以上',
  '女 20才以上',
  '女 20～34才',
  '女 35～49才',
  '女 50才以上',
  '主婦',
  '女 50～59才',
  '主婦 <0～3才の子供あり>',
  '女 18～34才',
  '女 25～39才',
  '男 20～49才',
  '主婦-59才',
  '女18-44才学働',
  '女15-39才',
  '主婦子供-12才',
  '男35-99才',
  '男女35-99才',
  '男女20-34才',
  '男女20-49才',
  '男女35-49才',
  '男女50-99才',
  '女20-49才',
  'TEEN+M1',
  '男女15-24才',
]

/** エリア定義 */
type RegionKey = 'kanto' | 'kansai' | 'nagoya'

const REGION_FILTER: Record<RegionKey, (val: string) => boolean> = {
  kanto: (v) => v.includes('関東'),
  kansai: (v) => v.includes('関西') || v.includes('近畿'),
  nagoya: (v) => v.includes('名古屋') || v.includes('中京') || v.includes('中部'),
}

const REGION_SHEET_NAMES: Record<RegionKey, string> = {
  kanto: '001関東',
  kansai: '002関西',
  nagoya: '003名古屋',
}

const REGION_FILE_LABELS: Record<RegionKey, string> = {
  kanto: '関東',
  kansai: '関西',
  nagoya: '名古屋',
}

/** Sharestヘッダー（改行付き） */
const SHAREST_HEADERS = [
  '',                      // A: 連番
  'ブランド\r\n固定',       // B
  '視聴率\r\n固定',         // C
  'JOB No.\r\n提供No',     // D
  '区\r\n分',              // E
  '放送局',                // F
  '放送日',                // G
  '曜\r\n日',              // H
  '開始\r\n時間',           // I
  '終了\r\n時間',           // J
  '番組タイトル/提供名',     // K
  'ジャンル名',             // L
  '秒数',                 // M
  'タイム\r\nランク',       // N
  'ブランド\r\nコード',     // O
  'ブランド名',             // P
  '世帯',                 // Q
  'ＡＬＬ',               // R
  '',                     // S: TG（動的）
]

/** Excel日付セルの値をYYYY/MM/DD文字列に変換 */
function formatDateValue(cell: XLSX.CellObject | undefined): string {
  if (!cell) return ''
  if (typeof cell.v === 'number') {
    const d = XLSX.SSF.parse_date_code(cell.v)
    if (d) {
      return `${d.y}/${String(d.m).padStart(2, '0')}/${String(d.d).padStart(2, '0')}`
    }
  }
  return String(cell.v)
}

export interface SharestExportResult {
  region: RegionKey
  fileName: string
  blob: Blob
  rowCount: number
}

/** ヘッダーセルのスタイル */
const headerStyle: Partial<ExcelJS.Style> = {
  font: { name: 'MS UI Gothic', size: 9 },
  fill: {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFF0F0F0' },
  },
  alignment: {
    vertical: 'middle',
    horizontal: 'center',
    wrapText: true,
  },
  border: {
    top: { style: 'thin', color: { argb: 'FFD0D0D0' } },
    bottom: { style: 'thin', color: { argb: 'FFD0D0D0' } },
    left: { style: 'thin', color: { argb: 'FFD0D0D0' } },
    right: { style: 'thin', color: { argb: 'FFD0D0D0' } },
  },
}

/** データセルのスタイル */
const dataStyle: Partial<ExcelJS.Style> = {
  font: { name: '游ゴシック', size: 11 },
  alignment: {
    vertical: 'middle',
  },
  border: {
    top: { style: 'thin', color: { argb: 'FFD0D0D0' } },
    bottom: { style: 'thin', color: { argb: 'FFD0D0D0' } },
    left: { style: 'thin', color: { argb: 'FFD0D0D0' } },
    right: { style: 'thin', color: { argb: 'FFD0D0D0' } },
  },
}

/**
 * iClimaxファイルからSharest用Excelを生成（エリア別）
 */
export type SharestPlanType = '初案' | '改案'

/**
 * iClimaxファイル名から案種別・サービス枠かどうかを判定する。
 * 例: 【iClimax改案サービス】トモダチ260831.xlsx -> { planType: '改案', isService: true }
 */
export function detectPlanTypeFromFileName(
  fileName: string,
): { planType: SharestPlanType | null; isService: boolean } {
  return {
    planType: fileName.includes('改案') ? '改案' : fileName.includes('初案') ? '初案' : null,
    isService: fileName.includes('サービス'),
  }
}

/**
 * iClimaxファイル名からCP名を取り出す。
 * 先頭の【】ブロック、末尾の注記（（関西のみ）など）と日付6桁を除いた部分をCP名とみなす。
 * 例: 【iClimax改案】ガンダム260820.xlsx        -> ガンダム
 *     【iClimax最終案】Boxing15 260416（Pのみ）  -> Boxing15
 *     【iClimax初案】8月マルチタイトル犯罪者260803 -> 8月マルチタイトル犯罪者
 */
export function detectCampaignNameFromFileName(fileName: string): string {
  let s = fileName.replace(/\.[^.]+$/, '')       // 拡張子
  s = s.replace(/^【[^】]*】/, '')                 // 先頭の【iClimax改案】など
  s = s.replace(/(（[^（）]*）|\([^()]*\))\s*$/g, '') // 末尾の注記（繰り返し除去は下のループで）
  s = s.replace(/(（[^（）]*）|\([^()]*\))\s*$/g, '')
  s = s.replace(/[\s_-]*\d{6}\s*$/, '')          // 末尾の日付6桁（先頭の「8月」等は消さない）
  return s.trim()
}

export async function generateSharestFiles(
  iclimaxFile: File,
  selectedTg: string,
  planType: SharestPlanType = '初案',
  regions: RegionKey[] = ['kanto', 'kansai', 'nagoya'],
  isService = false,
  campaignName = '',
): Promise<SharestExportResult[]> {
  const buffer = await iclimaxFile.arrayBuffer()
  const wb = XLSX.read(buffer, { type: 'array' })
  const ws = wb.Sheets[wb.SheetNames[0]]
  if (!ws) throw new Error('シートが見つかりません')

  const range = XLSX.utils.decode_range(ws['!ref'] ?? 'A1')

  // エリアごとに行データを振り分け
  const regionRows: Record<RegionKey, Array<{
    seqNo: number
    jobNo: string
    station: string
    date: string
    dayOfWeek: string
    startTime: string
    endTime: string
    seconds: string
  }>> = {
    kanto: [],
    kansai: [],
    nagoya: [],
  }

  for (let r = 1; r <= range.e.r; r++) {
    const cCell = ws[XLSX.utils.encode_cell({ r, c: 2 })] // C列: 地区
    if (!cCell) continue
    const regionStr = String(cCell.v)

    const aCell = ws[XLSX.utils.encode_cell({ r, c: 0 })]
    const seqNo = aCell ? Number(aCell.v) : 0

    const bCell = ws[XLSX.utils.encode_cell({ r, c: 1 })]
    const jobNo = bCell ? String(bCell.v) : ''

    const dCell = ws[XLSX.utils.encode_cell({ r, c: 3 })]
    const station = dCell ? String(dCell.v) : ''

    const eCell = ws[XLSX.utils.encode_cell({ r, c: 4 })]
    const date = formatDateValue(eCell)

    const fCell = ws[XLSX.utils.encode_cell({ r, c: 5 })]
    const dayOfWeek = fCell ? String(fCell.v) : ''

    const gCell = ws[XLSX.utils.encode_cell({ r, c: 6 })]
    const startTime = gCell ? String(gCell.v) : ''

    const hCell = ws[XLSX.utils.encode_cell({ r, c: 7 })]
    const endTime = hCell ? String(hCell.v) : ''

    const iCell = ws[XLSX.utils.encode_cell({ r, c: 8 })]
    const seconds = iCell ? String(iCell.v) : ''

    const rowData = { seqNo, jobNo, station, date, dayOfWeek, startTime, endTime, seconds }

    for (const key of regions) {
      if (REGION_FILTER[key](regionStr)) {
        regionRows[key].push(rowData)
        break
      }
    }
  }

  // エリアごとにExcelJSでスタイル付きExcelファイルを生成
  const results: SharestExportResult[] = []

  for (const region of regions) {
    const rows = regionRows[region]
    if (rows.length === 0) continue

    const ewb = new ExcelJS.Workbook()
    const ews = ewb.addWorksheet(REGION_SHEET_NAMES[region])

    // 列幅を設定（全列 8.17 = 元ファイルと同じ）
    for (let i = 1; i <= 19; i++) {
      ews.getColumn(i).width = 9
    }

    // 全データセルのデフォルト書式を「文字列」に設定
    for (let i = 1; i <= 19; i++) {
      ews.getColumn(i).numFmt = '@'
    }

    // ヘッダー行
    const headers = [...SHAREST_HEADERS]
    headers[18] = selectedTg
    const headerRow = ews.addRow(headers)
    headerRow.height = 22.5
    headerRow.eachCell({ includeEmpty: true }, (cell) => {
      cell.style = headerStyle as ExcelJS.Style
    })
    // 空セル（A1）にもスタイル適用
    for (let c = 1; c <= 19; c++) {
      const cell = headerRow.getCell(c)
      cell.style = headerStyle as ExcelJS.Style
    }

    // データ行
    for (const row of rows) {
      const dataRow = ews.addRow([
        String(row.seqNo),  // A: 連番（文字列として）
        '',                  // B: ブランド固定
        '',                  // C: 視聴率固定
        row.jobNo,           // D: JOB No.
        '',                  // E: 区分
        row.station,         // F: 放送局
        row.date,            // G: 放送日
        row.dayOfWeek,       // H: 曜日
        row.startTime,       // I: 開始時間
        row.endTime,         // J: 終了時間
        '',                  // K: 番組タイトル
        '',                  // L: ジャンル名
        row.seconds,         // M: 秒数（iClimax I列）
        '',                  // N: タイムランク
        '',                  // O: ブランドコード
        '',                  // P: ブランド名
        null,                // Q: 世帯（空）
        null,                // R: ALL（空）
        null,                // S: TG（空）
      ])
      for (let c = 1; c <= 19; c++) {
        dataRow.getCell(c).style = dataStyle as ExcelJS.Style
      }
    }

    const xlsxBuf = await ewb.xlsx.writeBuffer()
    const blob = new Blob([xlsxBuf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })

    results.push({
      region,
      // サービス枠は案種別の後ろに「サービス」、末尾にCP名を付ける
      // 例: 【sharest】関東_改案サービス_260910（Boxing）.xlsx
      fileName: `【sharest】${REGION_FILE_LABELS[region]}_${planType}${isService ? 'サービス' : ''}_${formatDateSuffix()}${campaignName ? `（${campaignName}）` : ''}.xlsx`,
      blob,
      rowCount: rows.length,
    })
  }

  return results
}

/** 今日の日付を YYMMDD 形式で返す (例: 260325) */
function formatDateSuffix(): string {
  const now = new Date()
  const yy = String(now.getFullYear()).slice(-2)
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const dd = String(now.getDate()).padStart(2, '0')
  return `${yy}${mm}${dd}`
}
