#[derive(Clone, Copy)]
enum Token {
    Number(f64),
    Symbol(u8),
}

pub fn calculate(expression: &str) -> Option<String> {
    if expression.len() > 256 {
        return None;
    }

    let normalized: String = expression.replace('×', "*").replace('÷', "/").replace('−', "-");
    let bytes: &[u8] = normalized.as_bytes();
    let mut tokens: Vec<Token> = Vec::new();
    let mut cursor: usize = 0;

    while let Some(&byte) = bytes.get(cursor) {
        if byte.is_ascii_whitespace() {
            cursor += 1;
        } else if byte.is_ascii_digit() || byte == b'.' {
            let start: usize = cursor;
            cursor += 1;
            while bytes.get(cursor).is_some_and(|byte: &u8| byte.is_ascii_digit() || *byte == b'.') {
                cursor += 1;
            }
            tokens.push(Token::Number(normalized[start..cursor].parse::<f64>().ok()?));
        } else if b"+-*/%^()".contains(&byte) {
            tokens.push(Token::Symbol(byte));
            cursor += 1;
        } else {
            return None;
        }
    }

    let mut index: usize = 0;
    let result: f64 = parse(&tokens, &mut index, 1)?;
    if index != tokens.len() {
        return None;
    }

    if result == 0.0 {
        return Some(String::from("0"));
    }
    if result.fract() == 0.0 && result.abs() < 1e15 {
        return Some(result.to_string());
    }

    let rounded: f64 = format!("{result:.14e}").parse::<f64>().ok()?;
    if !(1e-9..1e15).contains(&rounded.abs()) {
        return Some(format!("{rounded:e}"));
    }
    Some(rounded.to_string())
}

fn parse(tokens: &[Token], index: &mut usize, minimum: u8) -> Option<f64> {
    let token: Token = *tokens.get(*index)?;
    *index += 1;
    let mut value: f64 = match token {
        Token::Number(number) => number,
        Token::Symbol(b'+') => parse(tokens, index, 3)?,
        Token::Symbol(b'-') => -parse(tokens, index, 3)?,
        Token::Symbol(b'(') => {
            let inner: f64 = parse(tokens, index, 1)?;
            if !matches!(tokens.get(*index), Some(Token::Symbol(b')'))) {
                return None;
            }
            *index += 1;
            inner
        }
        Token::Symbol(_) => return None,
    };

    while let Some(Token::Symbol(operator)) = tokens.get(*index).copied() {
        let strength: u8 = match operator {
            b'+' | b'-' => 1,
            b'*' | b'/' | b'%' => 2,
            b'^' => 4,
            _ => break,
        };
        if strength < minimum {
            break;
        }

        *index += 1;
        let next_minimum: u8 = if operator == b'^' { strength } else { strength + 1 };
        let right: f64 = parse(tokens, index, next_minimum)?;
        value = match operator {
            b'+' => value + right,
            b'-' => value - right,
            b'*' => value * right,
            b'/' => value / right,
            b'%' => value % right,
            b'^' => value.powf(right),
            _ => unreachable!(),
        };
        if !value.is_finite() {
            return None;
        }
    }
    value.is_finite().then_some(value)
}

#[cfg(test)]
mod tests {
    use super::calculate;

    #[test]
    fn evaluates_arithmetic() {
        let examples: [(&str, &str); 10] = [
            ("20 * 10", "200"),
            ("2 + 3 * 4", "14"),
            ("(2 + 3) × 4", "20"),
            ("2^3^2", "512"),
            ("-2^2", "-4"),
            ("2^-2", "0.25"),
            (".1 + .2", "0.3"),
            ("50 ÷ 2", "25"),
            ("17 % 5", "2"),
            ("4-4", "0"),
        ];
        for (expression, result) in examples {
            assert_eq!(calculate(expression).as_deref(), Some(result), "{expression}");
        }
    }

    #[test]
    fn rejects_invalid_input() {
        let expressions: [&str; 8] = ["", "1/0", "2 +", "(2 + 3", ".^0", "2 3", "1...2", "alert(1)"];
        for expression in expressions {
            assert_eq!(calculate(expression), None, "{expression}");
        }
    }
}
