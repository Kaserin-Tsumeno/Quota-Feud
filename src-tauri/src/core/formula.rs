use anyhow::{anyhow, Result};
use std::collections::HashMap;

/// Safe, zero-eval mathematical expression evaluator for custom balance-to-CNY conversion rules.
///
/// Supported variables:
///   - `raw` (or `x`): raw balance
///   - `usd_cny` (or `fx`): active USD -> CNY exchange rate
///   - `factor`: provider's conversion_factor
///
/// Supported syntax:
///   - Arithmetic: `+`, `-`, `*`, `/`, `%`, `^` (right-associative power), unary `+`/`-`, `(...)`
///   - Comparisons: `<`, `<=`, `>`, `>=`, `==`, `!=` (evaluate to `1.0` or `0.0`)
///   - Ternary: `cond ? a : b`
///   - Functions: `min(a,b)`, `max(a,b)`, `abs(x)`, `floor(x)`, `ceil(x)`,
///                `round(x)` / `round(x, digits)`, `clamp(x, lo, hi)`, `if(cond, a, b)`
pub fn evaluate_formula(expr: &str, vars: &HashMap<&str, f64>) -> Result<f64> {
    let trimmed = expr.trim();
    if trimmed.is_empty() {
        return Err(anyhow!("公式不能为空 / Formula cannot be empty"));
    }
    if trimmed.len() > 512 {
        return Err(anyhow!("公式过长（上限 512 字符）/ Formula too long"));
    }

    let tokens = tokenize(trimmed)?;
    let mut parser = Parser {
        tokens: &tokens,
        pos: 0,
        vars,
        depth: 0,
    };
    let val = parser.parse_ternary()?;
    if parser.pos < parser.tokens.len() {
        return Err(anyhow!(
            "公式存在多余字符 / Unexpected token near {:?}",
            parser.tokens[parser.pos]
        ));
    }
    if !val.is_finite() {
        return Err(anyhow!("公式计算结果非有限数值（如除以 0）/ Result is not finite"));
    }
    Ok(val)
}

#[derive(Debug, Clone, PartialEq)]
enum Token {
    Num(f64),
    Ident(String),
    Plus,
    Minus,
    Star,
    Slash,
    Percent,
    Caret,
    LParen,
    RParen,
    Comma,
    Question,
    Colon,
    Lt,
    Le,
    Gt,
    Ge,
    Eq,
    Ne,
}

fn tokenize(input: &str) -> Result<Vec<Token>> {
    let chars: Vec<char> = input.chars().collect();
    let mut out = Vec::new();
    let mut i = 0;

    while i < chars.len() {
        let c = chars[i];
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        if c.is_ascii_digit() || c == '.' {
            let start = i;
            let mut dot_count = 0;
            while i < chars.len() && (chars[i].is_ascii_digit() || chars[i] == '.') {
                if chars[i] == '.' {
                    dot_count += 1;
                }
                i += 1;
            }
            if dot_count > 1 {
                return Err(anyhow!("数字格式无效 / Invalid number"));
            }
            let s: String = chars[start..i].iter().collect();
            let n: f64 = s
                .parse()
                .map_err(|_| anyhow!("无法解析数字 `{s}` / Invalid number `{s}`"))?;
            out.push(Token::Num(n));
            continue;
        }
        if c.is_ascii_alphabetic() || c == '_' {
            let start = i;
            while i < chars.len() && (chars[i].is_ascii_alphanumeric() || chars[i] == '_') {
                i += 1;
            }
            let ident: String = chars[start..i].iter().collect();
            out.push(Token::Ident(ident.to_lowercase()));
            continue;
        }

        let next = chars.get(i + 1).copied();
        match (c, next) {
            ('<', Some('=')) => {
                out.push(Token::Le);
                i += 2;
            }
            ('>', Some('=')) => {
                out.push(Token::Ge);
                i += 2;
            }
            ('=', Some('=')) => {
                out.push(Token::Eq);
                i += 2;
            }
            ('!', Some('=')) => {
                out.push(Token::Ne);
                i += 2;
            }
            ('<', _) => {
                out.push(Token::Lt);
                i += 1;
            }
            ('>', _) => {
                out.push(Token::Gt);
                i += 1;
            }
            ('+', _) => {
                out.push(Token::Plus);
                i += 1;
            }
            ('-', _) => {
                out.push(Token::Minus);
                i += 1;
            }
            ('*', _) => {
                out.push(Token::Star);
                i += 1;
            }
            ('/', _) => {
                out.push(Token::Slash);
                i += 1;
            }
            ('%', _) => {
                out.push(Token::Percent);
                i += 1;
            }
            ('^', _) => {
                out.push(Token::Caret);
                i += 1;
            }
            ('(', _) => {
                out.push(Token::LParen);
                i += 1;
            }
            (')', _) => {
                out.push(Token::RParen);
                i += 1;
            }
            (',', _) => {
                out.push(Token::Comma);
                i += 1;
            }
            ('?', _) => {
                out.push(Token::Question);
                i += 1;
            }
            (':', _) => {
                out.push(Token::Colon);
                i += 1;
            }
            _ => return Err(anyhow!("不支持的字符 `{c}` / Unsupported character `{c}`")),
        }
    }

    Ok(out)
}

struct Parser<'a> {
    tokens: &'a [Token],
    pos: usize,
    vars: &'a HashMap<&'a str, f64>,
    depth: usize,
}

impl<'a> Parser<'a> {
    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.pos)
    }

    fn bump(&mut self) -> Option<Token> {
        let t = self.tokens.get(self.pos).cloned();
        if t.is_some() {
            self.pos += 1;
        }
        t
    }

    fn enter(&mut self) -> Result<()> {
        self.depth += 1;
        if self.depth > 64 {
            return Err(anyhow!("公式嵌套层级过深 / Expression nesting too deep"));
        }
        Ok(())
    }

    fn leave(&mut self) {
        self.depth = self.depth.saturating_sub(1);
    }

    fn parse_ternary(&mut self) -> Result<f64> {
        self.enter()?;
        let cond = self.parse_comparison()?;
        let res = if matches!(self.peek(), Some(Token::Question)) {
            self.bump();
            let then_val = self.parse_ternary()?;
            if !matches!(self.bump(), Some(Token::Colon)) {
                return Err(anyhow!("三元表达式缺少 `:` / Expected `:` in ternary"));
            }
            let else_val = self.parse_ternary()?;
            if cond != 0.0 {
                then_val
            } else {
                else_val
            }
        } else {
            cond
        };
        self.leave();
        Ok(res)
    }

    fn parse_comparison(&mut self) -> Result<f64> {
        let mut left = self.parse_add_sub()?;
        loop {
            let op = match self.peek() {
                Some(Token::Lt) => 1,
                Some(Token::Le) => 2,
                Some(Token::Gt) => 3,
                Some(Token::Ge) => 4,
                Some(Token::Eq) => 5,
                Some(Token::Ne) => 6,
                _ => break,
            };
            self.bump();
            let right = self.parse_add_sub()?;
            let ok = match op {
                1 => left < right,
                2 => left <= right,
                3 => left > right,
                4 => left >= right,
                5 => (left - right).abs() < 1e-9,
                _ => (left - right).abs() >= 1e-9,
            };
            left = if ok { 1.0 } else { 0.0 };
        }
        Ok(left)
    }

    fn parse_add_sub(&mut self) -> Result<f64> {
        let mut left = self.parse_mul_div()?;
        loop {
            match self.peek() {
                Some(Token::Plus) => {
                    self.bump();
                    left += self.parse_mul_div()?;
                }
                Some(Token::Minus) => {
                    self.bump();
                    left -= self.parse_mul_div()?;
                }
                _ => break,
            }
        }
        Ok(left)
    }

    fn parse_mul_div(&mut self) -> Result<f64> {
        let mut left = self.parse_power()?;
        loop {
            match self.peek() {
                Some(Token::Star) => {
                    self.bump();
                    left *= self.parse_power()?;
                }
                Some(Token::Slash) => {
                    self.bump();
                    let rhs = self.parse_power()?;
                    if rhs.abs() < 1e-12 {
                        return Err(anyhow!("公式除数为 0 / Division by zero"));
                    }
                    left /= rhs;
                }
                Some(Token::Percent) => {
                    self.bump();
                    let rhs = self.parse_power()?;
                    if rhs.abs() < 1e-12 {
                        return Err(anyhow!("取余除数为 0 / Modulo by zero"));
                    }
                    left %= rhs;
                }
                _ => break,
            }
        }
        Ok(left)
    }

    fn parse_power(&mut self) -> Result<f64> {
        let base = self.parse_unary()?;
        if matches!(self.peek(), Some(Token::Caret)) {
            self.bump();
            let exp = self.parse_power()?;
            Ok(base.powf(exp))
        } else {
            Ok(base)
        }
    }

    fn parse_unary(&mut self) -> Result<f64> {
        match self.peek() {
            Some(Token::Plus) => {
                self.bump();
                self.parse_unary()
            }
            Some(Token::Minus) => {
                self.bump();
                Ok(-self.parse_unary()?)
            }
            _ => self.parse_primary(),
        }
    }

    fn parse_primary(&mut self) -> Result<f64> {
        match self.bump() {
            Some(Token::Num(n)) => Ok(n),
            Some(Token::LParen) => {
                let val = self.parse_ternary()?;
                if !matches!(self.bump(), Some(Token::RParen)) {
                    return Err(anyhow!("缺少右括号 `)` / Missing closing parenthesis"));
                }
                Ok(val)
            }
            Some(Token::Ident(name)) => {
                if matches!(self.peek(), Some(Token::LParen)) {
                    self.bump(); // consume '('
                    let mut args = Vec::new();
                    if !matches!(self.peek(), Some(Token::RParen)) {
                        loop {
                            args.push(self.parse_ternary()?);
                            if matches!(self.peek(), Some(Token::Comma)) {
                                self.bump();
                            } else {
                                break;
                            }
                        }
                    }
                    if !matches!(self.bump(), Some(Token::RParen)) {
                        return Err(anyhow!("函数 `{name}` 缺少右括号 `)`"));
                    }
                    eval_function(&name, &args)
                } else {
                    self.vars
                        .get(name.as_str())
                        .copied()
                        .ok_or_else(|| {
                            anyhow!(
                                "未知变量 `{name}`（可用变量: raw, usd_cny, factor）/ Unknown variable `{name}`"
                            )
                        })
                }
            }
            other => Err(anyhow!(
                "公式语法错误，遇到意外符号 {:?} / Unexpected token {:?}",
                other,
                other
            )),
        }
    }
}

fn eval_function(name: &str, args: &[f64]) -> Result<f64> {
    match name {
        "abs" if args.len() == 1 => Ok(args[0].abs()),
        "floor" if args.len() == 1 => Ok(args[0].floor()),
        "ceil" if args.len() == 1 => Ok(args[0].ceil()),
        "round" if args.len() == 1 => Ok(args[0].round()),
        "round" if args.len() == 2 => {
            let digits = args[1].clamp(0.0, 8.0).round() as i32;
            let mul = 10f64.powi(digits);
            Ok((args[0] * mul).round() / mul)
        }
        "min" if args.len() >= 2 => Ok(args.iter().copied().fold(f64::INFINITY, f64::min)),
        "max" if args.len() >= 2 => Ok(args.iter().copied().fold(f64::NEG_INFINITY, f64::max)),
        "clamp" if args.len() == 3 => Ok(args[0].clamp(args[1], args[2])),
        "if" if args.len() == 3 => Ok(if args[0] != 0.0 { args[1] } else { args[2] }),
        _ => Err(anyhow!(
            "未知函数或参数个数错误: `{name}`({} args)",
            args.len()
        )),
    }
}

pub fn eval_provider_formula(expr: &str, raw: f64, usd_cny: f64, factor: f64) -> Result<f64> {
    let mut vars = HashMap::new();
    vars.insert("raw", raw);
    vars.insert("x", raw);
    vars.insert("usd_cny", usd_cny);
    vars.insert("fx", usd_cny);
    vars.insert("factor", factor);
    evaluate_formula(expr, &vars)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evaluates_arithmetic_and_functions() {
        let v = eval_provider_formula("(raw - 1000) / 20000 * 0.85", 41000.0, 7.2, 1.0).unwrap();
        assert!((v - 1.7).abs() < 1e-6);

        let r = eval_provider_formula("round(max(0, raw) * usd_cny * 0.3, 2)", 10.0, 7.25, 1.0)
            .unwrap();
        assert!((r - 21.75).abs() < 1e-6);
    }

    #[test]
    fn evaluates_tiered_pricing_ternary_and_if() {
        // First 100 units at ¥2, remainder at ¥1.5
        let expr = "raw <= 100 ? raw * 2 : 200 + (raw - 100) * 1.5";
        assert!((eval_provider_formula(expr, 50.0, 7.2, 1.0).unwrap() - 100.0).abs() < 1e-6);
        assert!((eval_provider_formula(expr, 140.0, 7.2, 1.0).unwrap() - 260.0).abs() < 1e-6);

        let expr2 = "if(raw > 0, clamp(raw * factor, 0, 500), 0)";
        assert!((eval_provider_formula(expr2, 300.0, 7.2, 2.0).unwrap() - 500.0).abs() < 1e-6);
    }

    #[test]
    fn rejects_div_by_zero_and_unknown_vars() {
        assert!(eval_provider_formula("raw / 0", 10.0, 7.2, 1.0).is_err());
        assert!(eval_provider_formula("raw + unknown_var", 10.0, 7.2, 1.0).is_err());
    }
}
