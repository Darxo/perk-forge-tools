::PerkExport.JSON <- {
	function encode( _value )
	{
		switch (typeof _value)
		{
			case "string":
				return this.encodeString(_value);

			case "integer":
			case "float":
				return _value.tostring();

			case "bool":
				return _value ? "true" : "false";

			case "array":
				return "[" + this.join(_value.map(@(_v) ::PerkExport.JSON.encode(_v))) + "]";

			case "table":
				local parts = [];
				foreach (key, value in _value)
				{
					parts.push(this.encodeString(key + "") + ":" + this.encode(value));
				}
				return "{" + this.join(parts) + "}";

			default:	// null, functions, instances
				return "null";
		}
	}

	// < > & are escaped too, so the payload stays plain text inside log.html, escaped or not
	function encodeString( _str )
	{
		local ret = "";
		local start = 0;
		for (local i = 0; i < _str.len(); ++i)
		{
			local c = _str[i];
			local escaped = null;
			switch (c)
			{
				case '"': escaped = "\\\""; break;
				case '\\': escaped = "\\\\"; break;
				case '\n': escaped = "\\n"; break;
				case '\r': escaped = "\\r"; break;
				case '\t': escaped = "\\t"; break;
				case '<': escaped = "\\u003c"; break;
				case '>': escaped = "\\u003e"; break;
				case '&': escaped = "\\u0026"; break;
				default:
					if (c >= 0 && c < 32) escaped = format("\\u%04x", c);	// UTF-8 bytes are negative and pass through
			}
			if (escaped != null)
			{
				ret += _str.slice(start, i) + escaped;
				start = i + 1;
			}
		}
		return "\"" + ret + _str.slice(start) + "\"";
	}

	function join( _parts )
	{
		if (_parts.len() == 0) return "";
		local ret = _parts[0];
		for (local i = 1; i < _parts.len(); ++i)
		{
			ret += "," + _parts[i];
		}
		return ret;
	}
};
