#[derive(Clone, Copy)]
enum Token {
    Number(f64),
    Variable,
    Function(fn(f64) -> f64),
    Symbol(u8),
}

#[derive(Clone, Copy)]
struct Linear {
    x: f64,
    constant: f64,
}

impl Linear {
    fn number(constant: f64) -> Self {
        Self { x: 0.0, constant }
    }

    fn scale(self, scale: f64) -> Self {
        if self.x == 0.0 {
            return Self::number(self.constant * scale);
        }
        Self { x: self.x * scale, constant: self.constant * scale }
    }

    fn apply(self, operator: u8, right: Self) -> Option<Self> {
        let value: Self = match operator {
            b'+' => Self { x: self.x + right.x, constant: self.constant + right.constant },
            b'-' => Self { x: self.x - right.x, constant: self.constant - right.constant },
            b'*' if self.x == 0.0 => right.scale(self.constant),
            b'*' if right.x == 0.0 => self.scale(right.constant),
            b'/' if right.x == 0.0 && right.constant != 0.0 => {
                Self { x: self.x / right.constant, constant: self.constant / right.constant }
            }
            b'%' if self.x == 0.0 && right.x == 0.0 && right.constant != 0.0 => Self::number(self.constant % right.constant),
            b'^' if self.x == 0.0 && right.x == 0.0 => Self::number(self.constant.powf(right.constant)),
            b'^' if right.x == 0.0 && right.constant == 1.0 => self,
            b'^' if right.x == 0.0 && right.constant == 0.0 => Self::number(1.0),
            _ => return None,
        };
        (!value.constant.is_nan() && value.x.is_finite()).then_some(value)
    }
}

pub fn calculate(expression: &str) -> Option<String> {
    if expression.len() > 256 {
        return None;
    }

    let normalized: String = expression.replace('×', "*").replace('÷', "/").replace('−', "-")
        .replace('π', " pi ").replace('τ', " tau ").replace('∞', " inf ").replace('√', " sqrt ");
    if let Some((left, right)) = normalized.split_once('=') {
        let difference: Linear = evaluate(left)?.apply(b'-', evaluate(right)?)?;
        if difference.x == 0.0 || !difference.constant.is_finite() {
            return None;
        }
        let result: f64 = -difference.constant / difference.x;
        if !result.is_finite() {
            return None;
        }
        return format_number(result).map(|answer: String| format!("x = {answer}"));
    }

    let result: Linear = evaluate(&normalized)?;
    let has_variable: bool = normalized.split(|character: char| !character.is_ascii_alphabetic()).any(|word: &str| word == "x");
    if has_variable {
        return None;
    }
    if result.constant.is_infinite() {
        if !normalized.contains("inf") {
            return None;
        }
        return Some(String::from(if result.constant.is_sign_negative() { "−∞" } else { "∞" }));
    }
    format_number(result.constant)
}

fn evaluate(expression: &str) -> Option<Linear> {
    let bytes: &[u8] = expression.as_bytes();
    let mut tokens: Vec<Token> = Vec::new();
    let mut cursor: usize = 0;

    while let Some(&byte) = bytes.get(cursor) {
        if byte.is_ascii_whitespace() {
            cursor += 1;
            continue;
        }

        let token: Token = if byte.is_ascii_digit() || byte == b'.' {
            let start: usize = cursor;
            cursor += 1;
            while bytes.get(cursor).is_some_and(|byte: &u8| byte.is_ascii_digit() || *byte == b'.') {
                cursor += 1;
            }
            Token::Number(expression[start..cursor].parse::<f64>().ok()?)
        } else if byte.is_ascii_alphabetic() {
            let start: usize = cursor;
            cursor += 1;
            while bytes.get(cursor).is_some_and(u8::is_ascii_alphabetic) {
                cursor += 1;
            }
            match &expression[start..cursor] {
                "pi" => Token::Number(std::f64::consts::PI),
                "tau" => Token::Number(std::f64::consts::TAU),
                "e" => Token::Number(std::f64::consts::E),
                "inf" | "infty" => Token::Number(f64::INFINITY),
                "x" => Token::Variable,
                "sqrt" => Token::Function(f64::sqrt),
                "abs" => Token::Function(f64::abs),
                "sin" => Token::Function(f64::sin),
                "cos" => Token::Function(f64::cos),
                "tan" => Token::Function(f64::tan),
                "ln" => Token::Function(f64::ln),
                "log" => Token::Function(f64::log10),
                _ => return None,
            }
        } else if b"+-*/%^()".contains(&byte) {
            cursor += 1;
            Token::Symbol(byte)
        } else {
            return None;
        };

        if (byte.is_ascii_alphabetic() || byte == b'(')
            && matches!(tokens.last(), Some(Token::Number(_) | Token::Variable | Token::Symbol(b')')))
        {
            tokens.push(Token::Symbol(b'*'));
        }
        tokens.push(token);
    }

    let mut index: usize = 0;
    let result: Linear = parse(&tokens, &mut index, 1)?;
    (index == tokens.len()).then_some(result)
}

fn format_number(result: f64) -> Option<String> {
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

fn parse(tokens: &[Token], index: &mut usize, minimum: u8) -> Option<Linear> {
    let token: Token = *tokens.get(*index)?;
    *index += 1;
    let mut value: Linear = match token {
        Token::Number(number) => Linear::number(number),
        Token::Variable => Linear { x: 1.0, constant: 0.0 },
        Token::Symbol(b'+') => parse(tokens, index, 3)?,
        Token::Symbol(b'-') => parse(tokens, index, 3)?.scale(-1.0),
        Token::Function(function) => {
            if !matches!(tokens.get(*index), Some(Token::Symbol(b'('))) {
                return None;
            }
            let argument: Linear = parse(tokens, index, 5)?;
            if argument.x != 0.0 {
                return None;
            }
            Linear::number(function(argument.constant))
        }
        Token::Symbol(b'(') => {
            let inner: Linear = parse(tokens, index, 1)?;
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
        value = value.apply(operator, parse(tokens, index, next_minimum)?)?;
    }

    (!value.constant.is_nan()).then_some(value)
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
    fn evaluates_symbols_and_functions() {
        assert_eq!(calculate("2π").as_deref(), Some("6.28318530717959"));
        assert_eq!(calculate("sqrt(9) + cos(0)").as_deref(), Some("4"));
        assert_eq!(calculate("√(16) + log(100)").as_deref(), Some("6"));
        assert_eq!(calculate("1 / ∞").as_deref(), Some("0"));
        assert_eq!(calculate("-inf").as_deref(), Some("−∞"));
        assert_eq!(calculate("∞ − ∞"), None);
    }

    #[test]
    fn solves_linear_equations() {
        assert_eq!(calculate("2x + 3 = 11").as_deref(), Some("x = 4"));
        assert_eq!(calculate("3(x - 1) = x + 7").as_deref(), Some("x = 5"));
        assert_eq!(calculate("x / 2 = -3").as_deref(), Some("x = -6"));
        assert_eq!(calculate("x + 1 = x + 2"), None);
        assert_eq!(calculate("x^2 = 4"), None);
        assert_eq!(calculate("x + 1"), None);
    }

    #[test]
    fn rejects_invalid_input() {
        let expressions: [&str; 8] = ["", "1/0", "2 +", "(2 + 3", ".^0", "2 3", "1...2", "alert(1)"];
        for expression in expressions {
            assert_eq!(calculate(expression), None, "{expression}");
        }
    }
}
