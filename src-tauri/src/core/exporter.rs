use crate::models::LedgerEntry;
use anyhow::Result;
use rust_xlsxwriter::{Format, Workbook};
use std::fs::File;
use std::io::Write;
use std::path::Path;

pub fn export_csv(path: &Path, entries: &[LedgerEntry]) -> Result<()> {
    let mut file = File::create(path)?;
    // Write UTF-8 BOM so Excel on Windows renders Chinese headers cleanly
    file.write_all(&[0xEF, 0xBB, 0xBF])?;
    let mut wtr = csv::Writer::from_writer(file);
    wtr.write_record([
        "时间",
        "站点",
        "类型",
        "原始单位",
        "变动前(原始)",
        "变动后(原始)",
        "变动量(原始)",
        "变动前(CNY)",
        "变动后(CNY)",
        "变动额(CNY)",
        "换算系数",
        "来源",
        "标签",
        "备注",
    ])?;

    for e in entries {
        let type_label = match e.entry_type.as_str() {
            "consume" => "消耗",
            "topup" => "充值/赠金",
            _ => "校准",
        };
        wtr.write_record([
            e.recorded_at.as_str(),
            e.provider_name.as_str(),
            type_label,
            e.unit_name.as_str(),
            &format!("{:.4}", e.raw_before),
            &format!("{:.4}", e.raw_after),
            &format!("{:.4}", e.raw_delta),
            &format!("{:.4}", e.cny_before),
            &format!("{:.4}", e.cny_after),
            &format!("{:.4}", e.cny_delta),
            &format!("{:.6}", e.fx_rate_used),
            e.source.as_str(),
            e.tag.as_str(),
            e.note.as_str(),
        ])?;
    }
    wtr.flush()?;
    Ok(())
}

pub fn export_xlsx(path: &Path, entries: &[LedgerEntry]) -> Result<()> {
    let mut workbook = Workbook::new();
    let sheet = workbook.add_worksheet();
    sheet.set_name("AI账单流水")?;

    let header_fmt = Format::new().set_bold();
    let num_fmt = Format::new().set_num_format("0.0000");
    let cny_fmt = Format::new().set_num_format("¥#,##0.00");

    let headers = [
        "时间",
        "站点",
        "类型",
        "原始单位",
        "变动前(原始)",
        "变动后(原始)",
        "变动量(原始)",
        "变动前(CNY)",
        "变动后(CNY)",
        "变动额(CNY)",
        "换算系数",
        "来源",
        "标签",
        "备注",
    ];
    for (col, h) in headers.iter().enumerate() {
        sheet.write_string_with_format(0, col as u16, *h, &header_fmt)?;
    }

    for (idx, e) in entries.iter().enumerate() {
        let row = (idx + 1) as u32;
        let type_label = match e.entry_type.as_str() {
            "consume" => "消耗",
            "topup" => "充值/赠金",
            _ => "校准",
        };
        sheet.write_string(row, 0, &e.recorded_at)?;
        sheet.write_string(row, 1, &e.provider_name)?;
        sheet.write_string(row, 2, type_label)?;
        sheet.write_string(row, 3, &e.unit_name)?;
        sheet.write_number_with_format(row, 4, e.raw_before, &num_fmt)?;
        sheet.write_number_with_format(row, 5, e.raw_after, &num_fmt)?;
        sheet.write_number_with_format(row, 6, e.raw_delta, &num_fmt)?;
        sheet.write_number_with_format(row, 7, e.cny_before, &cny_fmt)?;
        sheet.write_number_with_format(row, 8, e.cny_after, &cny_fmt)?;
        sheet.write_number_with_format(row, 9, e.cny_delta, &cny_fmt)?;
        sheet.write_number_with_format(row, 10, e.fx_rate_used, &num_fmt)?;
        sheet.write_string(row, 11, &e.source)?;
        sheet.write_string(row, 12, &e.tag)?;
        sheet.write_string(row, 13, &e.note)?;
    }

    sheet.set_column_width(0, 22)?;
    sheet.set_column_width(1, 18)?;
    sheet.set_column_width(2, 11)?;
    sheet.set_column_width(12, 14)?;
    sheet.set_column_width(13, 28)?;

    workbook.save(path)?;
    Ok(())
}
