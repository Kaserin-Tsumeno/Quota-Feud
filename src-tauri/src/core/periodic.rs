use crate::models::{CycleInfo, Provider};
use chrono::{Datelike, Duration, Local, NaiveDate};
use serde_json::Value;

#[derive(Debug, Clone)]
pub struct PeriodicPolicy {
    /// "balance" | "periodic"
    pub algo: String,
    /// "monthly_day" | "calendar_month" | "daily" | "weekly" | "interval_days"
    pub cycle_type: String,
    /// Day of month (1-31) for monthly_day, weekday (1=Mon..7=Sun) for weekly, N days for interval_days
    pub cycle_day: u32,
    /// Quota granted/reset each cycle (in provider's raw unit)
    pub cycle_quota_raw: Option<f64>,
    /// "reset" (overwrite with quota) | "accumulate" (add quota to current balance)
    pub cycle_rollover: String,
    /// Optional anchor YYYY-MM-DD for interval_days
    pub anchor_date: Option<NaiveDate>,
}

impl PeriodicPolicy {
    pub fn from_provider(provider: &Provider) -> Self {
        let cfg = &provider.adapter_config;
        let algo = cfg
            .get("billing_algo")
            .and_then(|v| v.as_str())
            .unwrap_or("balance")
            .to_string();
        let cycle_type = cfg
            .get("cycle_type")
            .and_then(|v| v.as_str())
            .unwrap_or("monthly_day")
            .to_string();
        let cycle_day = cfg
            .get("cycle_day")
            .and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse().ok())))
            .unwrap_or(1) as u32;
        let cycle_quota_raw = cfg.get("cycle_quota_raw").and_then(|v| {
            v.as_f64()
                .or_else(|| v.as_str().and_then(|s| s.trim().parse::<f64>().ok()))
        });
        let cycle_rollover = cfg
            .get("cycle_rollover")
            .and_then(|v| v.as_str())
            .unwrap_or("reset")
            .to_string();
        let anchor_date = cfg
            .get("cycle_anchor_date")
            .and_then(|v| v.as_str())
            .and_then(|s| NaiveDate::parse_from_str(s.trim(), "%Y-%m-%d").ok());

        Self {
            algo,
            cycle_type,
            cycle_day: cycle_day.max(1),
            cycle_quota_raw: cycle_quota_raw.filter(|q| *q > 0.0),
            cycle_rollover,
            anchor_date,
        }
    }

    pub fn is_periodic(&self) -> bool {
        self.algo == "periodic"
    }

    /// Returns `(current_cycle_start_date, next_reset_date)` for a given local date.
    pub fn cycle_bounds(&self, today: NaiveDate) -> (NaiveDate, NaiveDate) {
        match self.cycle_type.as_str() {
            "daily" => (today, today + Duration::days(1)),
            "calendar_month" => {
                let start = NaiveDate::from_ymd_opt(today.year(), today.month(), 1).unwrap();
                let next = add_months_clamped(start, 1, 1);
                (start, next)
            }
            "monthly_day" => {
                let target_day = self.cycle_day.clamp(1, 31);
                let this_month_reset = clamped_date(today.year(), today.month(), target_day);
                if today >= this_month_reset {
                    let next = add_months_clamped(this_month_reset, 1, target_day);
                    (this_month_reset, next)
                } else {
                    let prev = add_months_clamped(this_month_reset, -1, target_day);
                    (prev, this_month_reset)
                }
            }
            "weekly" => {
                // 1 = Monday .. 7 = Sunday
                let target_wd = self.cycle_day.clamp(1, 7) as i64;
                let cur_wd = today.weekday().number_from_monday() as i64;
                let diff = (cur_wd - target_wd + 7) % 7;
                let start = today - Duration::days(diff);
                (start, start + Duration::days(7))
            }
            "interval_days" => {
                let step = (self.cycle_day.clamp(1, 365)) as i64;
                let anchor = self.anchor_date.unwrap_or(today);
                let elapsed = (today - anchor).num_days();
                let periods = elapsed.div_euclid(step);
                let start = anchor + Duration::days(periods * step);
                (start, start + Duration::days(step))
            }
            _ => (today, today + Duration::days(1)),
        }
    }

    pub fn human_label(&self) -> String {
        let action = if self.cycle_rollover == "accumulate" {
            "发放"
        } else {
            "重置"
        };
        match self.cycle_type.as_str() {
            "daily" => format!("自然日每日{action}"),
            "calendar_month" => format!("自然月1日{action}"),
            "monthly_day" => format!("每月{}日{action}", self.cycle_day.clamp(1, 31)),
            "weekly" => {
                let wd = match self.cycle_day.clamp(1, 7) {
                    1 => "周一",
                    2 => "周二",
                    3 => "周三",
                    4 => "周四",
                    5 => "周五",
                    6 => "周六",
                    _ => "周日",
                };
                format!("每{wd}{action}")
            }
            "interval_days" => format!("每{}天{action}", self.cycle_day.clamp(1, 365)),
            _ => format!("周期{action}"),
        }
    }

    pub fn build_cycle_info(&self, current_raw: Option<f64>) -> Option<CycleInfo> {
        if !self.is_periodic() {
            return None;
        }
        let today = Local::now().date_naive();
        let (start, next) = self.cycle_bounds(today);
        let days_remaining = (next - today).num_days().max(0);
        let percent_remaining = match (current_raw, self.cycle_quota_raw) {
            (Some(cur), Some(q)) if q > 0.0 => Some(((cur / q) * 100.0).clamp(0.0, 100.0)),
            _ => None,
        };
        Some(CycleInfo {
            algo: self.algo.clone(),
            cycle_type: self.cycle_type.clone(),
            label: self.human_label(),
            cycle_start_date: start.format("%Y-%m-%d").to_string(),
            next_reset_date: next.format("%Y-%m-%d").to_string(),
            days_remaining,
            quota_raw: self.cycle_quota_raw,
            rollover: self.cycle_rollover.clone(),
            percent_remaining,
        })
    }
}

fn days_in_month(year: i32, month: u32) -> u32 {
    let (ny, nm) = if month == 12 {
        (year + 1, 1)
    } else {
        (year, month + 1)
    };
    let next_first = NaiveDate::from_ymd_opt(ny, nm, 1).unwrap();
    let cur_first = NaiveDate::from_ymd_opt(year, month, 1).unwrap();
    (next_first - cur_first).num_days() as u32
}

fn clamped_date(year: i32, month: u32, day: u32) -> NaiveDate {
    let max_d = days_in_month(year, month);
    NaiveDate::from_ymd_opt(year, month, day.min(max_d)).unwrap()
}

fn add_months_clamped(base: NaiveDate, delta_months: i32, target_day: u32) -> NaiveDate {
    let total_months = base.year() * 12 + (base.month() as i32 - 1) + delta_months;
    let year = total_months.div_euclid(12);
    let month = (total_months.rem_euclid(12) + 1) as u32;
    clamped_date(year, month, target_day)
}

#[allow(dead_code)]
pub fn is_periodic_config(cfg: &Value) -> bool {
    cfg.get("billing_algo")
        .and_then(|v| v.as_str())
        .map(|s| s == "periodic")
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk(cycle_type: &str, cycle_day: u32) -> PeriodicPolicy {
        PeriodicPolicy {
            algo: "periodic".into(),
            cycle_type: cycle_type.into(),
            cycle_day,
            cycle_quota_raw: Some(200_000.0),
            cycle_rollover: "reset".into(),
            anchor_date: Some(NaiveDate::from_ymd_opt(2026, 12, 1).unwrap()),
        }
    }

    #[test]
    fn monthly_day_2_bounds() {
        let p = mk("monthly_day", 2);
        // Dec 16 -> cycle started Dec 2, next reset Jan 2
        let (s, n) = p.cycle_bounds(NaiveDate::from_ymd_opt(2026, 12, 16).unwrap());
        assert_eq!(s, NaiveDate::from_ymd_opt(2026, 12, 2).unwrap());
        assert_eq!(n, NaiveDate::from_ymd_opt(2027, 1, 2).unwrap());

        // Dec 1 -> cycle started Nov 2, next reset Dec 2
        let (s2, n2) = p.cycle_bounds(NaiveDate::from_ymd_opt(2026, 12, 1).unwrap());
        assert_eq!(s2, NaiveDate::from_ymd_opt(2026, 11, 2).unwrap());
        assert_eq!(n2, NaiveDate::from_ymd_opt(2026, 12, 2).unwrap());
    }

    #[test]
    fn monthly_day_31_clamps_in_february() {
        let p = mk("monthly_day", 31);
        let (s, n) = p.cycle_bounds(NaiveDate::from_ymd_opt(2026, 2, 10).unwrap());
        assert_eq!(s, NaiveDate::from_ymd_opt(2026, 1, 31).unwrap());
        assert_eq!(n, NaiveDate::from_ymd_opt(2026, 2, 28).unwrap());
    }

    #[test]
    fn daily_and_calendar_month_bounds() {
        let d = mk("daily", 1);
        let (s, n) = d.cycle_bounds(NaiveDate::from_ymd_opt(2026, 12, 16).unwrap());
        assert_eq!(s, NaiveDate::from_ymd_opt(2026, 12, 16).unwrap());
        assert_eq!(n, NaiveDate::from_ymd_opt(2026, 12, 17).unwrap());

        let m = mk("calendar_month", 1);
        let (ms, mn) = m.cycle_bounds(NaiveDate::from_ymd_opt(2026, 12, 16).unwrap());
        assert_eq!(ms, NaiveDate::from_ymd_opt(2026, 12, 1).unwrap());
        assert_eq!(mn, NaiveDate::from_ymd_opt(2027, 1, 1).unwrap());
    }
}
