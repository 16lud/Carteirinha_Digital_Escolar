const express = require('express');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const db = require('./database');
const bcrypt = require('bcryptjs');

const app = express();
if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET não foi configurado no arquivo .env');
}


app.use(cors());
app.use(express.json());


// Middleware para verificar o token JWT
function autenticarToken(req, res, next) {
  const autorizacao = req.headers.authorization;

  if (!autorizacao) {
    return res.status(401).json({
      erro: 'Token não informado.'
    });
  }

  const partes = autorizacao.split(' ');
  const token = partes[1];

  if (partes[0] !== 'Bearer' || !token) {
    return res.status(401).json({
      erro: 'Formato de token inválido.'
    });
  }

  jwt.verify(token, process.env.JWT_SECRET, (erro, dados) => {
    if (erro) {
      return res.status(401).json({
        erro: 'Token inválido ou expirado.'
      });
    }

    req.usuario = dados;
    next();
  });
}

// Rota inicial da API
app.get('/', (req, res) => {
  res.json({ mensagem: 'API do Sistema de Carteirinha funcionando com sucesso!' });
});

// ---------------------------------------------------------
// UC-002: AUTENTICAÇÃO DE USUÁRIO
// ---------------------------------------------------------
app.post('/auth/login', (req, res) => {
  console.log('REQUISIÇÃO DE LOGIN RECEBIDA!');

  const { email, senha } = req.body;

  // Verificar campos obrigatórios
  if (!email || !senha) {
    return res.status(400).json({
      erro: 'Informe o e-mail e a senha.'
    });
  }

  const emailFormatado = email.trim().toLowerCase();

  // Buscar usuário pelo e-mail
  const sql = `
    SELECT
      id,
      nome,
      email,
      senha_hash,
      tipo_perfil,
      status
    FROM usuario
    WHERE email = ?
  `;

  db.query(sql, [emailFormatado], async (err, resultados) => {
    if (err) {
      console.error('Erro no login:', err);

      return res.status(500).json({
        erro: 'Erro ao realizar autenticação.'
      });
    }

    // Verificar se o usuário existe
    if (resultados.length === 0) {
      return res.status(401).json({
        erro: 'E-mail ou senha incorretos.'
      });
    }

    const usuario = resultados[0];

    // Verificar se a conta está ativa
    if (usuario.status !== 'ativo') {
      return res.status(403).json({
        erro: 'Esta conta está inativa.'
      });
    }

    // Verificar se possui perfil válido
    if (!['estudante', 'motorista'].includes(usuario.tipo_perfil)) {
      return res.status(403).json({
        erro: 'Perfil de usuário inválido.'
      });
    }

    try {
      // Comparar senha informada com o hash armazenado
      const senhaCorreta = await bcrypt.compare(
        senha,
        usuario.senha_hash
      );
      console.log('E-mail encontrado:', usuario.email);
      console.log('Hash existe:', !!usuario.senha_hash);
      console.log('Senha corresponde:', senhaCorreta);


      if (!senhaCorreta) {
        return res.status(401).json({
          erro: 'E-mail ou senha incorretos.'
        });
      }

      // Gerar token JWT
      const token = jwt.sign(
        {
          id: usuario.id,
          perfil: usuario.tipo_perfil
        },
        process.env.JWT_SECRET,
        {
          expiresIn: '4h'
        }
      );

      // Responder com os dados do usuário
      return res.json({
        mensagem: 'Login realizado com sucesso!',
        token,
        usuario: {
          id: usuario.id,
          nome: usuario.nome,
          email: usuario.email,
          perfil: usuario.tipo_perfil
        }
      });

    } catch (erro) {
      console.error('Erro na autenticação:', erro);

      return res.status(500).json({
        erro: 'Erro interno ao realizar login.'
      });
    }
  });
});

// ---------------------------------------------------------
// UC-003: EXIBIR CARTEIRINHA DIGITAL
// ---------------------------------------------------------

app.get('/minha-carteirinha', autenticarToken, (req, res) => {

  if (req.usuario.perfil !== 'estudante') {
    return res.status(403).json({
      erro: 'Acesso permitido somente para estudantes.'
    });
  }

  const sql = `
    SELECT
      u.nome,
      e.matricula,
      e.turma,
      e.turno,
      es.nome AS escola,
      c.codigo_qr,
      c.data_emissao,
      c.validade,
      c.status AS status_carteirinha
    FROM estudante e
    INNER JOIN usuario u ON e.usuario_id = u.id
    INNER JOIN escola es ON e.escola_id = es.id
    INNER JOIN carteirinha c ON c.estudante_id = e.id
    WHERE u.id = ?
  `;

  db.query(sql, [req.usuario.id], (err, resultados) => {

    if (err) {
      console.error('Erro ao consultar carteirinha:', err);

      return res.status(500).json({
        erro: 'Erro ao consultar carteirinha.'
      });
    }

    if (resultados.length === 0) {
      return res.status(404).json({
        erro: 'Carteirinha não encontrada.'
      });
    }

    res.json(resultados[0]);
  });
});


// ---------------------------------------------------------
// ROTAS DA API PARA O CRUD DE ESTUDANTE
// ---------------------------------------------------------

// 1. READ: Listar todos os estudantes (com alias 'nome' para casar com o Angular)

// ---------------------------------------------------------
// MIDDLEWARE: AUTENTICAÇÃO JWT
// ---------------------------------------------------------

function autenticarToken(req, res, next) {

  // Receber o token enviado pelo Angular
  const authHeader = req.headers.authorization;

  const token = authHeader && authHeader.split(' ')[1];

  // Verificar se o token foi enviado
  if (!token) {
    return res.status(401).json({
      erro: 'Acesso negado. Faça login primeiro.'
    });
  }

  try {
    // Validar o token
    const usuario = jwt.verify(
      token,
      process.env.JWT_SECRET
    );

    // Guardar os dados do usuário na requisição
    req.usuario = usuario;

    next();

  } catch (erro) {
    return res.status(403).json({
      erro: 'Token inválido ou expirado.'
    });
  }
}

// ---------------------------------------------------------
// UC-003: CONSULTAR CARTEIRINHA DIGITAL DO ESTUDANTE
// ---------------------------------------------------------

app.get('/minha-carteirinha', autenticarToken, (req, res) => {
  if (req.usuario.perfil !== 'estudante') {
    return res.status(403).json({
      erro: 'Apenas estudantes podem consultar esta carteirinha.'
    });
  }

  const sql = `
    SELECT
      u.nome,
      u.email,
      e.matricula,
      e.turma,
      e.turno,
      es.nome AS escola
    FROM estudante e
    INNER JOIN usuario u ON e.usuario_id = u.id
    INNER JOIN escola es ON e.escola_id = es.id
    WHERE u.id = ?
  `;

  db.query(sql, [req.usuario.id], (err, resultados) => {
    if (err) {
      console.error('Erro ao consultar carteirinha:', err);
      return res.status(500).json({
        erro: 'Erro ao consultar carteirinha.'
      });
    }

    if (resultados.length === 0) {
      return res.status(404).json({
        erro: 'Carteirinha não encontrada.'
      });
    }

    const estudante = resultados[0];

    res.json({
      ...estudante,
      codigoQr: `MATRICULA:${estudante.matricula}`
    });
  });
});


// ---------------------------------------------------------
// UC-005: VALIDAR CARTEIRINHA PELO MOTORISTA
// ---------------------------------------------------------

app.post('/validar-carteirinha', autenticarToken, (req, res) => {
  if (req.usuario.perfil !== 'motorista') {
    return res.status(403).json({
      erro: 'Apenas motoristas podem validar carteirinhas.'
    });
  }

  const codigoRecebido = String(req.body.codigo || '').trim();

  if (!codigoRecebido) {
    return res.status(400).json({
      erro: 'Informe o código da carteirinha.'
    });
  }

  const matricula = codigoRecebido.replace(/^MATRICULA:/, '');

  const sql = `
    SELECT
      u.nome,
      e.matricula,
      e.turma,
      e.turno,
      es.nome AS escola
    FROM estudante e
    INNER JOIN usuario u ON e.usuario_id = u.id
    INNER JOIN escola es ON e.escola_id = es.id
    WHERE e.matricula = ?
      AND u.status = 'ativo'
  `;

  db.query(sql, [matricula], (err, resultados) => {
    if (err) {
      console.error('Erro ao validar carteirinha:', err);
      return res.status(500).json({
        erro: 'Erro ao validar carteirinha.'
      });
    }

    if (resultados.length === 0) {
      return res.status(404).json({
        valido: false,
        mensagem: 'Carteirinha inválida ou estudante inativo.'
      });
    }

    res.json({
      valido: true,
      mensagem: 'Carteirinha válida!',
      estudante: resultados[0]
    });
  });
});


app.get('/estudantes', (req, res) => {
  const sql = `
    SELECT 
      e.id,
      u.nome AS nome,
      u.email,
      e.matricula,
      e.turma,
      e.turno,
      es.nome AS escola
    FROM estudante e
    INNER JOIN usuario u ON e.usuario_id = u.id
    INNER JOIN escola es ON e.escola_id = es.id;
  `;

  db.query(sql, (err, results) => {
    if (err) {
      console.error(' ERRO NO GET /estudantes:', err);
      return res.status(500).json({ erro: 'Erro ao consultar estudantes no banco', detalhes: err });
    }
    res.json(results);
  });
});

// 2. CREATE: Cadastrar um novo estudante (Criando o usuário dinamicamente)
// 2. CREATE: Cadastrar estudante e usuário
app.post('/estudantes', (req, res) => {
  console.log('REQUISIÇÃO DE CADASTRO RECEBIDA!');
  console.log('Dados recebidos:', req.body);
  const { nome, email, senha, matricula, turma, turno } = req.body;

  // Validar os campos
  if (!nome || !email || !senha || !matricula || !turma || !turno) {
    return res.status(400).json({
      erro: 'Preencha todos os campos.'
    });
  }

  const dados = {
    nome: nome.trim(),
    email: email.trim().toLowerCase(),
    matricula: matricula.trim(),
    turma: turma.trim(),
    turno: turno.trim()
  };

  if (dados.nome.length > 100 ||
      dados.email.length > 100 ||
      dados.turma.length > 10 ||
      dados.matricula.length > 200) {
    return res.status(400).json({
      erro: 'Um ou mais campos ultrapassaram o limite permitido.'
    });
  }

  if (senha.length < 8) {
    return res.status(400).json({
      erro: 'A senha precisa ter pelo menos 8 caracteres.'
    });
  }

  // Verificar se o e-mail já está cadastrado
  db.query(
    'SELECT id FROM usuario WHERE email = ?',
    [dados.email],
    (err, resultados) => {
      if (err) {
        console.error('Erro ao verificar e-mail:', err);
        return res.status(500).json({
          erro: 'Erro ao verificar cadastro.'
        });
        console.log('VERIFICAÇÃO DO E-MAIL CONCLUÍDA');
      }

      if (resultados.length > 0) {
        return res.status(409).json({
          erro: 'Este e-mail já está cadastrado.'
        });
      }

      // Proteger a senha
      bcrypt.hash(senha, 10, (errHash, senhaHash) => {
        if (errHash) {
          console.log('TRANSAÇÃO INICIADA');
          console.error('Erro ao proteger senha:', errHash);
          return res.status(500).json({
            erro: 'Erro ao processar senha.'
          });
        }

        // Iniciar transação
        db.beginTransaction((errTransacao) => {
          if (errTransacao) {
            return res.status(500).json({
              erro: 'Não foi possível iniciar o cadastro.'
            }); console.log('CADASTRO CONCLUÍDO!');
          }

          const sqlUsuario = `
            INSERT INTO usuario
            (nome, email, senha_hash, tipo_perfil, status)
            VALUES (?, ?, ?, ?, ?)
          `;

          db.query(
            sqlUsuario,
            [
              dados.nome,
              dados.email,
              senhaHash,
              'estudante',
              'ativo'
            ],
            (errUsuario, resultadoUsuario) => {
              if (errUsuario) {
                return db.rollback(() => {
                  console.error('Erro ao cadastrar usuário:', errUsuario);
                  res.status(500).json({
                    erro: 'Erro ao cadastrar usuário.'
                  });
                });
              }

              const sqlEstudante = `
                INSERT INTO estudante
                (usuario_id, matricula, escola_id, turma, turno)
                VALUES (?, ?, ?, ?, ?)
              `;

              db.query(
                sqlEstudante,
                [
                  resultadoUsuario.insertId,
                  dados.matricula,
                  1,
                  dados.turma,
                  dados.turno
                ],
                (errEstudante, resultadoEstudante) => {
                  if (errEstudante) {
                    return db.rollback(() => {
                      console.error('Erro ao cadastrar estudante:', errEstudante);
                      res.status(500).json({
                        erro: 'Erro ao cadastrar estudante.'
                      });
                    });
                  }
                  

// Criar o código único da carteirinha
const codigoQr = require('crypto').randomUUID();

const sqlCarteirinha = `
  INSERT INTO carteirinha
  (estudante_id, data_emissao, validade, status, codigo_qr)
  VALUES (?, CURDATE(), NULL, 'ativa', ?)
`;

db.query(
  sqlCarteirinha,
  [resultadoEstudante.insertId, codigoQr],
  (errCarteirinha) => {
    if (errCarteirinha) {
      return db.rollback(() => {
        console.error('Erro ao criar carteirinha:', errCarteirinha);
        res.status(500).json({
          erro: 'Erro ao gerar carteirinha.'
        });
      });
    }

    // Só confirmar o cadastro depois de criar a carteirinha
    db.commit((errCommit) => {
      if (errCommit) {
        return db.rollback(() => {
          console.error('Erro ao finalizar cadastro:', errCommit);
          res.status(500).json({
            erro: 'Erro ao finalizar cadastro.'
          });
        });
      }

      res.status(201).json({
        mensagem: 'Cadastro e carteirinha realizados com sucesso!',
        id: resultadoEstudante.insertId
      });
    });
  }
));

// 3. UPDATE: Atualizar turma e turno do estudante
app.put('/estudantes/:id', (req, res) => {
  const { id } = req.params;
  const { turma, turno } = req.body;

  const sql = `
    UPDATE estudante
    SET turma = ?, turno = ?
    WHERE id = ?
  `;

  db.query(sql, [turma, turno, id], (err, result) => {
    if (err) {
      console.error('Erro ao atualizar estudante:', err);
      return res.status(500).json({
        erro: 'Erro ao atualizar estudante'
      });
    }

    if (result.affectedRows === 0) {
      return db.query(
        'SELECT id FROM estudante WHERE id = ?',
        [id],
        (errCheck, rows) => {
          if (errCheck) {
            return res.status(500).json({
              erro: 'Erro ao verificar estudante'
            });
          }

          if (rows.length === 0) {
            return res.status(404).json({
              mensagem: 'Estudante não encontrado'
            });
          }

          return res.json({
            mensagem: 'Nenhuma alteração necessária.'
          });
        }
      );
    }

    res.json({
      mensagem: 'Estudante atualizado com sucesso!'
    });
  });
});


// 4. DELETE: Excluir um estudante pelo ID
app.delete('/estudantes/:id', (req, res) => {
  const { id } = req.params;

  const sql = `DELETE FROM estudante WHERE id = ?;`;

  db.query(sql, [id], (err, result) => {
    if (err) {
      console.error(' ERRO NO DELETE /estudantes:', err);
      return res.status(500).json({ erro: 'Erro ao deletar estudante', detalhes: err });
    }
    if (result.affectedRows === 0) {
      return res.status(404).json({ mensagem: 'Estudante não encontrado' });
    }
    res.json({ mensagem: 'Estudante removido com sucesso!' });
  });
});
const PORT = 3000;

app.listen(PORT, () => {
  console.log('BACKEND CORRETO - VERSÃO DE TESTE');
  console.log(`Servidor rodando em http://localhost:${PORT}`);

  // Listar todos os usuários cadastrados
  const sql = `
    SELECT
      id,
      nome,
      email,
      tipo_perfil,
      status
    FROM usuario
    ORDER BY id DESC
  `;

  db.query(sql, (err, resultados) => {
    if (err) {
      console.error('Erro ao listar usuários:', err);
      return;
    }

    console.log('\n===== USUÁRIOS CADASTRADOS =====');
    console.table(resultados);
    console.log('===== FIM DA LISTA =====\n');
  });
});