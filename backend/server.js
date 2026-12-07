
const express = require('express');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('./database');
require('dotenv').config();

const app = express();
const PORT = 3000;

// Verificar configuração do JWT
if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET não configurado no arquivo .env');
}

// Configurações
app.use(cors());
app.use(express.json());

// =====================================================
// ROTA INICIAL
// =====================================================

app.get('/', (req, res) => {
  res.json({
    mensagem: 'API do Sistema de Carteirinha funcionando com sucesso!'
  });
});

// =====================================================
// MIDDLEWARE DE AUTENTICAÇÃO JWT
// =====================================================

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

// =====================================================
// UC-002: LOGIN
// =====================================================

app.post('/auth/login', (req, res) => {
  const { email, senha } = req.body;

  if (!email || !senha) {
    return res.status(400).json({
      erro: 'Informe o e-mail e a senha.'
    });
  }

  const emailFormatado = email.trim().toLowerCase();

  const sql = `
    SELECT id, nome, email, senha_hash, tipo_perfil, status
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

    if (resultados.length === 0) {
      return res.status(401).json({
        erro: 'E-mail ou senha incorretos.'
      });
    }

    const usuario = resultados[0];

    if (usuario.status !== 'ativo') {
      return res.status(403).json({
        erro: 'Esta conta está inativa.'
      });
    }

    if (!['estudante', 'motorista'].includes(usuario.tipo_perfil)) {
      return res.status(403).json({
        erro: 'Perfil de usuário inválido.'
      });
    }

    try {
      const senhaCorreta = await bcrypt.compare(
        senha,
        usuario.senha_hash
      );

      if (!senhaCorreta) {
        return res.status(401).json({
          erro: 'E-mail ou senha incorretos.'
        });
      }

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

// =====================================================
// UC-003: CONSULTAR CARTEIRINHA DIGITAL
// =====================================================

app.get('/minha-carteirinha', autenticarToken, (req, res) => {

  if (req.usuario.perfil !== 'estudante') {
    return res.status(403).json({
      erro: 'Acesso permitido somente para estudantes.'
    });
  }

  const sql = `
    SELECT
      u.nome,
      u.email,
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

// =====================================================
// UC-005: VALIDAR CARTEIRINHA PELO MOTORISTA
// =====================================================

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

  const sql = `
    SELECT
      u.nome,
      e.matricula,
      e.turma,
      e.turno,
      es.nome AS escola,
      c.codigo_qr
    FROM carteirinha c
    INNER JOIN estudante e ON c.estudante_id = e.id
    INNER JOIN usuario u ON e.usuario_id = u.id
    INNER JOIN escola es ON e.escola_id = es.id
    WHERE c.codigo_qr = ?
      AND c.status = 'ativa'
      AND u.status = 'ativo'
  `;

  db.query(sql, [codigoRecebido], (err, resultados) => {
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

// =====================================================
// CRUD DE ESTUDANTES
// =====================================================

// READ: Listar estudantes

app.get('/estudantes', (req, res) => {
  const sql = `
    SELECT
      e.id,
      u.nome,
      u.email,
      e.matricula,
      e.turma,
      e.turno,
      es.nome AS escola
    FROM estudante e
    INNER JOIN usuario u ON e.usuario_id = u.id
    INNER JOIN escola es ON e.escola_id = es.id
  `;

  db.query(sql, (err, resultados) => {
    if (err) {
      console.error('Erro ao consultar estudantes:', err);
      return res.status(500).json({
        erro: 'Erro ao consultar estudantes.'
      });
    }

    res.json(resultados);
  });
});

// CREATE: Cadastrar estudante e gerar carteirinha

app.post('/estudantes', (req, res) => {
  const { nome, email, senha, matricula, turma, turno } = req.body;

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

  if (
    dados.nome.length > 100 ||
    dados.email.length > 100 ||
    dados.turma.length > 10 ||
    dados.matricula.length > 200
  ) {
    return res.status(400).json({
      erro: 'Um ou mais campos ultrapassaram o limite permitido.'
    });
  }

  if (senha.length < 8) {
    return res.status(400).json({
      erro: 'A senha precisa ter pelo menos 8 caracteres.'
    });
  }

  if (!['Matutino', 'Vespertino', 'Noturno'].includes(dados.turno)) {
    return res.status(400).json({
      erro: 'Turno inválido.'
    });
  }

  db.query(
    'SELECT id FROM usuario WHERE email = ?',
    [dados.email],
    (err, resultados) => {

      if (err) {
        console.error('Erro ao verificar e-mail:', err);
        return res.status(500).json({
          erro: 'Erro ao verificar cadastro.'
        });
      }

      if (resultados.length > 0) {
        return res.status(409).json({
          erro: 'Este e-mail já está cadastrado.'
        });
      }

      // Gerar hash da senha
      bcrypt.hash(senha, 10, (errHash, senhaHash) => {

        if (errHash) {
          console.error('Erro ao proteger senha:', errHash);
          return res.status(500).json({
            erro: 'Erro ao processar senha.'
          });
        }

        // Iniciar transação
        db.beginTransaction((errTransacao) => {

          if (errTransacao) {
            console.error('Erro na transação:', errTransacao);
            return res.status(500).json({
              erro: 'Não foi possível iniciar o cadastro.'
            });
          }

          const sqlUsuario = `
            INSERT INTO usuario
            (nome, email, senha_hash, tipo_perfil, status)
            VALUES (?, ?, ?, 'estudante', 'ativo')
          `;

          db.query(
            sqlUsuario,
            [dados.nome, dados.email, senhaHash],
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

                  // Gerar código único e persistente
                  const codigoQr = crypto.randomUUID();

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
                          console.error('Erro ao gerar carteirinha:', errCarteirinha);
                          res.status(500).json({
                            erro: 'Erro ao gerar carteirinha.'
                          });
                        });
                      }

                      // Confirmar todas as operações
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
                  );
                }
              );
            }
          );
        });
      });
    }
  );
});

// UPDATE: Atualizar turma e turno

app.put('/estudantes/:id', (req, res) => {
  const { id } = req.params;
  const { turma, turno } = req.body;

  if (!turma || !turno) {
    return res.status(400).json({
      erro: 'Informe a turma e o turno.'
    });
  }

  if (!['Matutino', 'Vespertino', 'Noturno'].includes(turno)) {
    return res.status(400).json({
      erro: 'Turno inválido.'
    });
  }

  const sql = `
    UPDATE estudante
    SET turma = ?, turno = ?
    WHERE id = ?
  `;

  db.query(sql, [turma.trim(), turno, id], (err, resultado) => {
    if (err) {
      console.error('Erro ao atualizar estudante:', err);
      return res.status(500).json({
        erro: 'Erro ao atualizar estudante.'
      });
    }

    if (resultado.affectedRows === 0) {
      return res.status(404).json({
        mensagem: 'Estudante não encontrado ou dados sem alteração.'
      });
    }

    res.json({
      mensagem: 'Estudante atualizado com sucesso!'
    });
  });
});

// DELETE: Excluir estudante

app.delete('/estudantes/:id', (req, res) => {
  const { id } = req.params;

  db.query(
    'DELETE FROM estudante WHERE id = ?',
    [id],
    (err, resultado) => {

      if (err) {
        console.error('Erro ao excluir estudante:', err);
        return res.status(500).json({
          erro: 'Erro ao excluir estudante.'
        });
      }

      if (resultado.affectedRows === 0) {
        return res.status(404).json({
          mensagem: 'Estudante não encontrado.'
        });
      }

      res.json({
        mensagem: 'Estudante removido com sucesso!'
      });
    }
  );
});

// =====================================================
// INICIALIZAÇÃO DO SERVIDOR
// =====================================================

app.listen(PORT, () => {
  console.log('======================================');
  console.log('SISTEMA DE CARTEIRINHA ESCOLAR DIGITAL');
  console.log(`Servidor rodando em http://localhost:${PORT}`);
  console.log('======================================');
});
